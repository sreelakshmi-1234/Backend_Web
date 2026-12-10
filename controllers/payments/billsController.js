const db = require('../../db');
const { formatLocalDate, convertToIndiaTime } = require("../../utils/timeChange");
const axios = require("axios");
require('dotenv').config();
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");
require('dotenv').config();
const { generateBillPDF, generateInvoicePDF, generateBillsPDF } = require('../../utils/invoiceHelper');
const {
  sendEmail
} = require("../../utils/brevoService");
async function generateUniqueBillId(db) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';

  function randomString() {
    let result = '';
    // 2 letters
    for (let i = 0; i < 2; i++) {
      result += letters[Math.floor(Math.random() * letters.length)];
    }
    // 1 digit
    result += numbers[Math.floor(Math.random() * numbers.length)];
    // 1 Letter
    result += letters[Math.floor(Math.random() * letters.length)];
    // 1 digit
    result += numbers[Math.floor(Math.random() * numbers.length)];
    // 2 letters
    for (let i = 0; i < 2; i++) {
      result += letters[Math.floor(Math.random() * letters.length)];
    }
    return result;
  }

  let result;
  let isUnique = false;

  while (!isUnique) {
    result = randomString();
    const [rows] = await db.query(
      `SELECT id FROM bills WHERE bill_id = ?`,
      [result]
    );
    if (rows.length === 0) {
      isUnique = true; // unique bill_id
    }
  }

  return 'BILLID-' + result;
}

const toUtcIsoString = (val) => {
  if (!val) return val;
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(val)) {
    return val.replace(' ', 'T');
  }
  return val;
}

const enrichBillsWithAppointments = async (bills, dbConn) => {
  if (!bills || !Array.isArray(bills) || bills.length === 0) return bills;

  const billIds = bills.map(b => b.id).filter(Boolean);
  if (billIds.length === 0) return bills;

  try {
    // 1) Fetch item-level appointment codes
    const [itemAppts] = await dbConn.query(
      `SELECT bi.bill_id, 
              COALESCE(uta.appointment_id, tma.appointment_id) AS item_appointment_code
         FROM bill_items bi
         LEFT JOIN user_treatments ut ON bi.item_type = 'treatment' AND bi.item_id = ut.id
         LEFT JOIN appointments uta ON ut.appointment_id = uta.id
         LEFT JOIN treatment_medications tm ON bi.item_type = 'medication' AND bi.item_id = tm.id
         LEFT JOIN appointments tma ON tm.appointment_id = tma.id
        WHERE bi.bill_id IN (?)`,
      [billIds]
    );

    const itemApptsByBill = (itemAppts || []).reduce((acc, row) => {
      acc[row.bill_id] = acc[row.bill_id] || [];
      if (row.item_appointment_code) {
        acc[row.bill_id].push(String(row.item_appointment_code).trim());
      }
      return acc;
    }, {});

    // 2) Collect any linked appointment integer IDs from bill.linked_appointment_ids
    const extraAptIds = [];
    for (const b of bills) {
      if (b.linked_appointment_ids) {
        try {
          const parsed = typeof b.linked_appointment_ids === 'string'
            ? JSON.parse(b.linked_appointment_ids)
            : b.linked_appointment_ids;
          if (Array.isArray(parsed)) {
            extraAptIds.push(...parsed);
          } else if (typeof b.linked_appointment_ids === 'string') {
            b.linked_appointment_ids.split(',').forEach(id => {
              const num = Number(id.trim());
              if (!isNaN(num) && num > 0) extraAptIds.push(num);
            });
          }
        } catch (e) {
          if (typeof b.linked_appointment_ids === 'string') {
            b.linked_appointment_ids.split(',').forEach(id => {
              const num = Number(id.trim());
              if (!isNaN(num) && num > 0) extraAptIds.push(num);
            });
          }
        }
      }
    }

    const uniqueExtraIds = [...new Set(extraAptIds.filter(Boolean))];
    const aptCodeById = {};
    if (uniqueExtraIds.length > 0) {
      const [extraRows] = await dbConn.query(
        `SELECT id, appointment_id FROM appointments WHERE id IN (?)`,
        [uniqueExtraIds]
      );
      (extraRows || []).forEach(r => {
        if (r.id && r.appointment_id) {
          aptCodeById[r.id] = String(r.appointment_id).trim();
        }
      });
    }

    // 3) Combine distinct appointment codes for each bill
    for (const b of bills) {
      const codes = [];
      const addCode = (code) => {
        if (!code) return;
        const str = String(code).trim();
        if (!str || str === 'N/A') return;
        const matches = str.match(/APT-[A-Za-z0-9-]+/g);
        if (matches && matches.length > 0) {
          matches.forEach(m => {
            const clean = m.trim();
            if (clean && !codes.includes(clean)) {
              codes.push(clean);
            }
          });
        } else {
          str.split(',').forEach(part => {
            const clean = part.trim();
            if (clean && !codes.includes(clean)) {
              codes.push(clean);
            }
          });
        }
      };

      // Add primary appointment code from bill
      if (b.appointment_id) {
        addCode(String(b.appointment_id));
      }

      // Add codes from linked_appointment_ids (chronological order)
      if (b.linked_appointment_ids) {
        try {
          const parsed = typeof b.linked_appointment_ids === 'string'
            ? JSON.parse(b.linked_appointment_ids)
            : b.linked_appointment_ids;
          if (Array.isArray(parsed)) {
            parsed.forEach(id => {
              if (aptCodeById[id]) addCode(aptCodeById[id]);
              else addCode(id);
            });
          }
        } catch (e) {}
      }

      // Add item-level appointment codes
      const itemCodes = itemApptsByBill[b.id] || [];
      itemCodes.forEach(addCode);

      b.raw_appointment_id = b.appointment_id;
      if (b.created_at) b.created_at = toUtcIsoString(b.created_at);
      if (b.updated_at) b.updated_at = toUtcIsoString(b.updated_at);
      if (b.latest_activity_at) b.latest_activity_at = toUtcIsoString(b.latest_activity_at);
      if (codes.length > 0) {
        b.appointment_id = codes.join(", ");
        b.appointment_ids = codes;
      }
    }
  } catch (err) {
    console.error("enrichBillsWithAppointments error:", err);
  }

  return bills;
};

const createBill = async (req, res, next) => {
  const currentUser = req.user;
  const { appointment_id, user_id, treatment_ids, type, medication_ids, discount, discount_type, amount, treatmentAmount, medicationAmount, consultationFee, bill_id, notes } = req.body;

  let resolvedAppointmentId = appointment_id;
  let clinic_id = currentUser.branch_id;

  if (appointment_id) {
    const [[apptRow]] = await db.query(
      `SELECT id, branch_id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
      [appointment_id, appointment_id]
    );
    if (apptRow?.id) {
      resolvedAppointmentId = apptRow.id;
      if (!clinic_id && apptRow.branch_id) clinic_id = apptRow.branch_id;
    }
  } else if (user_id) {
    const [[latestAppt]] = await db.query(
      `SELECT id, branch_id FROM appointments WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [user_id]
    );
    if (latestAppt?.id) {
      resolvedAppointmentId = latestAppt.id;
      if (!clinic_id && latestAppt.branch_id) clinic_id = latestAppt.branch_id;
    }
  }

  if (!resolvedAppointmentId || !user_id || !type) {
    return res.status(400).json({ success: false, message: "user_id and apt_id and type are required" });
  }

  if (!clinic_id) {
    if (bill_id) {
      const [[existingBill]] = await db.query(`SELECT clinic_id FROM bills WHERE id = ?`, [bill_id]);
      if (existingBill?.clinic_id) clinic_id = existingBill.clinic_id;
    }
    if (!clinic_id && req.body.clinic_id) {
      clinic_id = req.body.clinic_id;
    }
    if (!clinic_id && req.body.branch_id) {
      clinic_id = req.body.branch_id;
    }
  }

  if (!clinic_id) {
    return res.status(401).json({ success: false, message: "Unauthorized or missing clinic identification" });
  }
  /**if(type === 'treatment' ){//&&(!Array.isArray(treatment_ids) || treatment_ids.length === 0)
    return res.status(400).json({ success: false, message: "treatment_ids[] are required"});
  } 
  else if(type === 'medication' &&(!Array.isArray(medication_ids) || medication_ids.length === 0)){
    return res.status(400).json({ success: false, message: "medications[] are required"});
  }*/

  console.log("appointment_id", appointment_id);
  console.log("user_id", user_id);
  console.log("treatment_ids", treatment_ids);
  console.log("type", type);
  console.log("bill_id", bill_id);
  console.log("medication_ids", medication_ids);

  const conn = await db.getConnection();
  try {
    const [[clinic]] = await conn.query(
      `SELECT treatment_billing_status, medication_billing_status FROM clinics WHERE id = ?`,
      [clinic_id]
    );

    // If both Treatment and Medication billing are disabled, reject all bills
    if (clinic && clinic.treatment_billing_status === 0 && clinic.medication_billing_status === 0) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: "Billing is disabled for this clinic.",
      });
    }

    if (type === "treatment" && clinic && clinic.treatment_billing_status === 0) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: "Treatment billing is disabled for this clinic.",
      });
    }

    if (type === "medication" && clinic && clinic.medication_billing_status === 0) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: "Medication billing is disabled for this clinic.",
      });
    }

    const [[getuser]] = await conn.query(`SELECT full_name FROM users WHERE id=?`, [user_id]);
    if (!getuser) {
      conn.release();
      return res.status(200).json({ success: false, message: "user not found" });
    }
    /* =========================================================================
     * DIRECT / CONSULTATION / QUICK BILL HANDLING
     * Handles generating a bill directly without requiring full clinical details,
     * using only the provided amount, optional discount, and notes.
     * ========================================================================= */
    if (type === 'consultation' || type === 'direct' || (type === 'treatment' && (!treatment_ids || treatment_ids.length === 0))
      || (type === 'medication' && (!medication_ids || medication_ids.length === 0))) {
      if (type === 'consultation') {
        const rawFee = consultationFee !== undefined && consultationFee !== null
          ? Number(consultationFee)
          : Number(amount || 0);

        // If consultation fee is less than 1 rupee (0, negative, etc.), do NOT create any bill and return validation error
        if (isNaN(rawFee) || rawFee < 1) {
          conn.release();
          return res.status(400).json({
            success: false,
            message: "You should enter a minimum amount",
          });
        }

        const [dupes] = await conn.query(
          `SELECT b.id FROM bills b JOIN bill_items bi ON b.id = bi.bill_id WHERE b.appointment_id=? AND b.user_id=? AND bi.item_name='Consultation Fee'`,
          [resolvedAppointmentId, user_id]
        );
        if (dupes.length > 0) {
          // If already billed (e.g. from Undo Check-In with "Keep the bill"), check in without duplicate billing
          await conn.query(
            `Update appointments SET checked_in_status=1 where id=?`,
            [resolvedAppointmentId]
          );
          conn.release();
          return res.status(200).json({
            success: true,
            message: "Consultation fee has already been billed. Checked in successfully.",
            bill_id: dupes[0].id,
            already_billed: true,
          });
        }
        await conn.query(
            `Update appointments SET checked_in_status=1 where id=?`,
            [resolvedAppointmentId]
        );
      } else if (type === 'medication') {
        const [[medbillingstatus]] = await conn.query(
          `SELECT medication_billing_status FROM clinics WHERE id=?`,
          [clinic_id]
        );
        if (!medbillingstatus || medbillingstatus.medication_billing_status === 0) {
          return res.status(400).json({
            success: false,
            message: "Medication billing is disabled for this clinic by Super Admin",
          });
        }
      }

      // Determine base amount
      const rawAmount = consultationFee ? Number(consultationFee) : Number(amount || 0);
      let finalAmount = rawAmount;
      const discVal = Number(discount || 0);

      // Apply discount if provided
      if (discount_type === "amount") {
        finalAmount = Math.max(0, rawAmount - discVal);
      } else if (discount_type === "percentage") {
        finalAmount = Math.max(0, rawAmount - ((rawAmount / 100) * discVal));
      }

      // Calculate super admin & clinic shares based on clinic account commission
      let commissionPercent = 0.0;
      let superAdminShare = 0.0;
      let clinicShare = finalAmount;

      const [getclinicaccounts] = await conn.query(
        `SELECT commission_percent FROM cashfree_clinic_accounts WHERE clinic_id=? AND active=1 AND status=0`,
        [clinic_id]
      );
      if (getclinicaccounts.length > 0 && getclinicaccounts[0].commission_percent !== null) {
        commissionPercent = Number(getclinicaccounts[0].commission_percent);
        superAdminShare = (finalAmount * commissionPercent) / 100;
        clinicShare = finalAmount - superAdminShare;
      }

      await conn.beginTransaction();

      // Set item_type for bill record: strictly ENUM('treatment', 'medication')
      const billItemType = type === 'medication' ? 'medication' : 'treatment';
      const discType = (discount_type === "percentage" || discount_type === "amount") ? discount_type : null;
      const patientFullName = getuser?.full_name || "";

      /* =========================================================================
       * DIRECT BILL INITIAL STATUS
       * Direct bills are generated as unpaid with paid_amount = 0 until payment occurs.
       * ========================================================================= */
      const directPaidAmount = 0;
      const directStatus = 'unpaid';

      // Insert or Update Bill Record
      const billNotes = notes ? String(notes).trim() : null;
      let directLinkedIds = [];
      if (bill_id) {
        const [[curBill]] = await conn.query(`SELECT appointment_id, linked_appointment_ids FROM bills WHERE id = ?`, [bill_id]);
        if (curBill?.linked_appointment_ids) {
          try {
            directLinkedIds = typeof curBill.linked_appointment_ids === 'string'
              ? JSON.parse(curBill.linked_appointment_ids)
              : curBill.linked_appointment_ids;
            if (!Array.isArray(directLinkedIds)) directLinkedIds = [];
          } catch (e) { directLinkedIds = []; }
        }
        if (curBill?.appointment_id && !directLinkedIds.includes(Number(curBill.appointment_id))) {
          directLinkedIds.push(Number(curBill.appointment_id));
        }
        if (resolvedAppointmentId && !directLinkedIds.includes(Number(resolvedAppointmentId))) {
          directLinkedIds.push(Number(resolvedAppointmentId));
        }
      }
      const directLinkedIdsJson = directLinkedIds.length > 0 ? JSON.stringify(directLinkedIds) : null;

      const [billResult] = await conn.query(
        bill_id ? `UPDATE bills SET user_id=?, created_by=?, appointment_id=?, clinic_id=?, discount=?, discount_type=?,
					total_amount=?, amount=?, paid_amount=?, status=IF(paid_amount >= amount, 'paid', IF(paid_amount>0, 'partially_paid', 'unpaid')), item_type=?, patient_name=?, notes=?,
					commission_percent=?, super_admin_share=?, clinic_share=?, linked_appointment_ids=COALESCE(?, linked_appointment_ids) WHERE id=?`:
          `INSERT INTO bills (user_id, created_by, appointment_id, clinic_id, discount, discount_type,
				 total_amount, amount, paid_amount, status, commission_percent, super_admin_share, clinic_share,
				 item_type, patient_name, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bill_id
          ? [user_id, currentUser.id, resolvedAppointmentId, clinic_id, discVal, discType, rawAmount, finalAmount, directPaidAmount, billItemType, patientFullName, billNotes, commissionPercent, superAdminShare, clinicShare, directLinkedIdsJson, bill_id]
          : [user_id, currentUser.id, resolvedAppointmentId, clinic_id, discVal, discType, rawAmount, finalAmount, directPaidAmount, directStatus, commissionPercent, superAdminShare, clinicShare, billItemType, patientFullName, billNotes]
      );

      const billId = bill_id ? bill_id : billResult.insertId;

      if (!bill_id) {
        const generatedBillId = await generateUniqueBillId(conn, 7);
        await conn.query(`UPDATE bills SET bill_id = ? WHERE id = ?`, [generatedBillId, billId]);
      }

      /* For consultation bills, create the consultation item in bill_items (item_type='treatment' as per ENUM, item_id=0) */
      if (type === 'consultation') {
        await conn.query(`DELETE FROM bill_items WHERE bill_id = ? AND item_name = 'Consultation Fee'`, [billId]);
        await conn.query(
          `INSERT INTO bill_items (item_type, bill_id, item_id, item_name, amount, paid_amount, status)
				 VALUES ('treatment', ?, 0, 'Consultation Fee', ?, 0, 'unpaid')`,
          [billId, finalAmount]
        );
      }

      /* For direct bills, clinical items are entered later via the Case Sheet,
       * so bill_items is kept empty and only the main bill record is created. */
      await conn.commit();

      const [items] = await conn.query(
        `SELECT id, bill_id, item_id, item_name, amount, paid_amount, (amount - paid_amount) AS due_amount, status, created_at, item_type
	         FROM bill_items
	        WHERE bill_id = ?`,
        [billId]
      );

      const [[bill]] = await conn.query(
        `SELECT id, user_id, bill_id, clinic_id, appointment_id, linked_appointment_ids, total_amount, amount, paid_amount,
	              (amount - paid_amount) AS due_amount, status, created_at, item_type
	         FROM bills
	        WHERE id = ?`,
        [billId]
      );

      if (bill) {
        await enrichBillsWithAppointments([bill], conn);
      }

      (items || []).forEach(i => { if (i.created_at) i.created_at = toUtcIsoString(i.created_at); });
      return res.json({ success: true, message: "Bill created successfully", bill, items });
    }
    else if (type === 'treatment' && treatment_ids.length > 0) {
      console.log("type", type);
      const uniqueIds = [...new Set(treatment_ids.map(Number))];
      const [treatments] = await conn.query(
        `SELECT id, treatment_name, amount
	         FROM user_treatments
	        WHERE id IN (?)
	          AND user_id = ?
	          AND (branch_id = ? OR branch_id IS NULL OR appointment_id = ?)
	          AND COALESCE(delete_status,0) = 0 
	          AND type=1`,
        [uniqueIds, user_id, clinic_id, appointment_id]
      );
      /*const [treatments] = await conn.query(
          `SELECT id, treatment_name, amount
             FROM user_treatments
            WHERE appointment_id=?
              AND COALESCE(delete_status,0) = 0 
              AND type=1`,
          [appointment_id]
        );*/

      if (treatments.length !== uniqueIds.length) {
        const foundIds = new Set(treatments.map(t => t.id));
        const missing = uniqueIds.filter(id => !foundIds.has(id));

        return res.status(404).json({
          success: false,
          message: "Some treatments not found for this user/clinic",
          missing_ids: missing
        });
      }

      const [dupes] = await conn.query(
        `SELECT item_id FROM bill_items WHERE item_id IN (?) AND item_type='treatment'`,
        [uniqueIds]
      );
      if (dupes.length > 0) {
        return res.status(400).json({
          success: false,
          message: "One or more treatments are already billed",
          treatment_ids: dupes.map(d => d.item_id)
        });
      }

      /* Calculate totalAmount strictly from the selected treatments */
      const totalAmount = treatments.reduce((sum, t) => sum + Number(t.amount || 0), 0);

      let after_discount_amount = totalAmount;
      if (discount_type === "amount") {
        after_discount_amount -= discount;
      }
      else if (discount_type === "percentage") {
        after_discount_amount = (after_discount_amount) - ((after_discount_amount / 100) * discount);
      }
      await conn.beginTransaction();
      const [getclinicaccounts] = await conn.query(`SELECT * FROM cashfree_clinic_accounts WHERE clinic_id=? AND active=1 AND status=0`, [clinic_id]);
      if (getclinicaccounts.length === 0) {
        if (conn) await conn.rollback();
        return res.status(200).json({ success: false, message: "Bank account not found,Please contact admin " })
      }
      const commissionPercent = getclinicaccounts[0].commission_percent;
      if (commissionPercent === null) {
        if (conn) await conn.rollback();
        return res.status(200).json({ success: false, message: "cannot generate bill,Commission percentage not set,Please contact admin " })
      }
      let superAdminShare = (after_discount_amount * commissionPercent) / 100;
      let clinicShare = after_discount_amount - superAdminShare;
      /* =========================================================================
       * TREATMENT BILLING: UPDATE SPECIFIC BILL OR CREATE NEW DISTINCT BILL
       * If a bill_id is provided, updates that specific bill with new treatments
       * and preserves its paid amount. If no bill_id is provided, creates a new bill.
       * Never deletes other bills so all generated bills remain accessible.
       * ========================================================================= */
      let targetBillId = bill_id;
      let carriedPaidAmount = 0;

      let existingLinkedIds = [];
      if (targetBillId) {
        const [existingBillsById] = await conn.query(
          `SELECT id, amount, total_amount, paid_amount, appointment_id, linked_appointment_ids FROM bills WHERE id=?`,
          [targetBillId]
        );
        if (existingBillsById.length > 0) {
          carriedPaidAmount = Number(existingBillsById[0].paid_amount || 0);
          if (existingBillsById[0].linked_appointment_ids) {
            try {
              existingLinkedIds = typeof existingBillsById[0].linked_appointment_ids === 'string'
                ? JSON.parse(existingBillsById[0].linked_appointment_ids)
                : existingBillsById[0].linked_appointment_ids;
              if (!Array.isArray(existingLinkedIds)) existingLinkedIds = [];
            } catch (e) { existingLinkedIds = []; }
          }
          if (existingBillsById[0].appointment_id && !existingLinkedIds.includes(Number(existingBillsById[0].appointment_id))) {
            existingLinkedIds.push(Number(existingBillsById[0].appointment_id));
          }
          if (appointment_id && !existingLinkedIds.includes(Number(appointment_id))) {
            existingLinkedIds.push(Number(appointment_id));
          }

          /* Validate that willing treatments total matches the direct bill amount when updating a direct bill */
          const [existingItems] = await conn.query(
            `SELECT id FROM bill_items WHERE bill_id=? AND item_type='treatment'`,
            [targetBillId]
          );
          const isDirectBill = existingItems.length === 0;
          const directBillAmount = Number(existingBillsById[0].total_amount || existingBillsById[0].amount || 0);
          if (isDirectBill && directBillAmount > 0 && Math.abs(totalAmount - directBillAmount) > 0.01) {
            if (conn) await conn.rollback();
            return res.status(400).json({
              success: false,
              message: `Total amount of willing treatments (₹${totalAmount}) must match the created bill amount (₹${directBillAmount}).`
            });
          }
        }
      }

      // Ensure bill record exists (update existing or create new distinct bill)
      let billId = targetBillId;
      if (!billId) {
        const [newBillRes] = await conn.query(
          `INSERT INTO bills (user_id, created_by, appointment_id, clinic_id, amount, discount, discount_type, total_amount, paid_amount, status, commission_percent, super_admin_share, clinic_share, item_type, patient_name)
				 VALUES (?, ?, ?, ?, 0, 0, NULL, 0, 0, 'unpaid', ?, ?, ?, 'treatment', ?)`,
          [user_id, currentUser.id, appointment_id, clinic_id, commissionPercent, 0, 0, getuser.full_name]
        );
        billId = newBillRes.insertId;
        const generatedBillId = await generateUniqueBillId(conn, 7);
        await conn.query(`UPDATE bills SET bill_id = ? WHERE id = ?`, [generatedBillId, billId]);
      }

      /* Insert newly selected treatments, avoiding duplicate line items */
      const [existingItemRows] = await conn.query(
        `SELECT item_id FROM bill_items WHERE bill_id=? AND item_type='treatment'`,
        [billId]
      );
      const existingItemIds = new Set(existingItemRows.map(r => Number(r.item_id)));
      const treatmentsToInsert = treatments.filter(t => !existingItemIds.has(Number(t.id)));

      if (treatmentsToInsert.length > 0) {
        const values = treatmentsToInsert.map(t => [
          billId,
          t.id,
          t.treatment_name || null,
          Number(t.amount || 0),
          0,
          'unpaid',
          'treatment'
        ]);
        await conn.query(
          `INSERT INTO bill_items (bill_id, item_id, item_name, amount, paid_amount, status, item_type) VALUES ?`,
          [values]
        );
      }

      /* Mark treatments as billed, advance any planning treatments to inprogress, and backfill branch_id */
      await conn.query(
        `UPDATE user_treatments 
			    SET bill_generated_status = 1,
			        status = IF(status='planning', 'inprogress', status),
			        branch_id = IFNULL(branch_id, ?)
			  WHERE id IN (?)`,
        [clinic_id, treatment_ids]
      );

      // Calculate total treatment cost dynamically from all items on this bill
      const [[itemsSum]] = await conn.query(
        `SELECT SUM(amount) AS sum_amount FROM bill_items WHERE bill_id=?`,
        [billId]
      );
      const computedTotalAmount = Number(itemsSum?.sum_amount || totalAmount);
      let computedAfterDiscount = computedTotalAmount;
      const discVal = Number(discount || 0);
      const validDiscountType = (discount_type === "percentage" || discount_type === "amount") ? discount_type : null;
      const validDiscount = validDiscountType && discVal > 0 ? discVal : null;

      if (validDiscountType === "amount") {
        computedAfterDiscount = Math.max(0, computedTotalAmount - discVal);
      } else if (validDiscountType === "percentage") {
        computedAfterDiscount = Math.max(0, computedTotalAmount - ((computedTotalAmount / 100) * discVal));
      }

      superAdminShare = (computedAfterDiscount * commissionPercent) / 100;
      clinicShare = computedAfterDiscount - superAdminShare;

      // Update the bill record with all totals, paid amount, and due status
      await conn.query(
        `UPDATE bills SET 
				user_id=?,
				created_by=?,
				appointment_id=?,
				clinic_id=?,
				amount=?,
				discount=?,
				discount_type=?,
				total_amount=?,
				paid_amount=?,
				status=IF(? >= ?, 'paid', IF(? > 0, 'partially_paid', 'unpaid')),
				commission_percent=?,
				super_admin_share=?,
				clinic_share=?,
				item_type='treatment',
				patient_name=?,
				linked_appointment_ids=COALESCE(?, linked_appointment_ids)
			 WHERE id=?`,
        [
          user_id,
          currentUser.id,
          appointment_id,
          clinic_id,
          computedAfterDiscount,
          validDiscount,
          validDiscountType,
          computedTotalAmount,
          carriedPaidAmount,
          carriedPaidAmount,
          computedAfterDiscount,
          carriedPaidAmount,
          commissionPercent,
          superAdminShare,
          clinicShare,
          getuser.full_name,
          existingLinkedIds.length > 0 ? JSON.stringify(existingLinkedIds) : null,
          billId
        ]
      );

      await conn.commit();

      const [items] = await conn.query(
        `SELECT id, bill_id, item_id, item_name, amount, paid_amount,
	              (amount - paid_amount) AS due_amount, status, created_at, item_type
	         FROM bill_items
	        WHERE bill_id = ?`,
        [billId]
      );

      const [[bill]] = await conn.query(
        `SELECT id, user_id, bill_id, clinic_id, appointment_id, linked_appointment_ids, total_amount, amount, paid_amount,
	              (amount - paid_amount) AS due_amount, status, created_at, item_type
	         FROM bills
	        WHERE id = ?`,
        [billId]
      );
      if (bill) {
        await enrichBillsWithAppointments([bill], conn);
      }
      (items || []).forEach(i => { if (i.created_at) i.created_at = toUtcIsoString(i.created_at); });
      return res.json({ success: true, message: targetBillId ? "Bill updated successfully" : "Bill created successfully", bill, items });
    }
    else if (type === 'medication') {
      console.log("type", type);
      const [[medbillingstatus]] = await conn.query(`SELECT medication_billing_status FROM clinics WHERE id=?`, [clinic_id]);
      if (medbillingstatus.medication_billing_status === 0) {

        return res.status(400).json({ success: false, message: "Medication billing is disabled for this clinic" });
      }
      const uniqueMedIds = [...new Set(medication_ids.map(Number))];


      const [medications] = await conn.query(
        `SELECT id, medication_name, price AS amount
	         FROM treatment_medications
	        WHERE id IN (?)
	          AND status = 0`,
        [uniqueMedIds]
      );

      if (medications.length !== uniqueMedIds.length) {
        const foundIds = new Set(medications.map(tm => tm.id));
        const missing = uniqueMedIds.filter(id => !foundIds.has(id));

        return res.status(404).json({
          success: false,
          message: "Some Medications not found for this user or medications completed",
          missing_ids: missing
        });
      }


      const [dupeMeds] = await conn.query(
        `SELECT item_id FROM bill_items WHERE item_id IN (?) AND item_type='medication'`,
        [uniqueMedIds]
      );
      if (dupeMeds.length > 0) {

        return res.status(400).json({
          success: false,
          message: "One or more Medications are already billed",
          medication_ids: dupeMeds.map(d => d.item_id)
        });
      }


      const totalAmount = medications.reduce((sum, t) => sum + Number(t.amount || 0), 0);
      let after_discount_amount = totalAmount;
      if (discount_type === "amount") {
        after_discount_amount -= discount;
      }
      else if (discount_type === "percentage") {
        after_discount_amount = (after_discount_amount) - ((after_discount_amount / 100) * discount);
      }
      await conn.beginTransaction();


      const [billResult] = await conn.query(
        `INSERT INTO bills (user_id,created_by,appointment_id, clinic_id,amount, total_amount, paid_amount, status,item_type,patient_name)
	       VALUES (?,?, ?,?,?, ?, 0, 'unpaid','medication',?)`,
        [user_id, currentUser.id, appointment_id, clinic_id, totalAmount, after_discount_amount, getuser.full_name]
      );
      const billId = billResult.insertId;
      const generatedBillId = await generateUniqueBillId(conn, 7);
      // const generatedBillId = `BILL-${String(billId).padStart(6, "0")}`;
      await conn.query(`UPDATE bills SET bill_id = ? WHERE id = ?`, [generatedBillId, billId]);

      const values = medications.map(tm => [
        'medication',
        billId,
        tm.id,
        tm.medication_name || null,
        Number(tm.amount || 0),
        0,                 // paid_amount
        'unpaid'           // status
      ]);

      await conn.query(
        `INSERT INTO bill_items (item_type,bill_id, item_id, item_name, amount, paid_amount, status)
	       VALUES ?`,
        [values]
      );
      await conn.query(`UPDATE treatment_medications SET bill_generated_status = 1 WHERE id IN (?)`, [medication_ids]);
      await conn.commit();
      return res.json({ success: true, message: "Bill created successfully" });
    }
    else {
      return res.status(400).json({ success: false, message: "Invalid bill type" });
    }
  }
  catch (error) {
    console.error('  createBill error:', error);
    try { if (conn) await conn.rollback(); } catch (_) { }
    return res.status(400).json({ success: false, message: error.message || "Failed to create bill" });
  } finally {
    if (conn) await conn.release();
  }
};


const getBills = async (req, res, next) => {
  const currentUser = req.user;
  let user_id, appointment_id, clinic_id;
  const type = req.body?.type;
  const { offset = 1, limit = 10 } = req.body;
  const offsett = (offset - 1) * limit;

  if (currentUser.role_id === 7) {
    user_id = currentUser.id;
    clinic_id = req.body ? req.body.clinic_id ? req.body.clinic_id : null : null;
  }
  else {
    return res.status(403).json({ success: false, message: "only patient can access" })
  }
  // } else if ([2, 3, 4, 5].includes(currentUser.role_id)) {
  //   user_id = req.body?.user_id;
  //   clinic_id = currentUser.branch_id;
  //   appointment_id = req.body?.appointment_id;
  // } else if ([1, 6].includes(currentUser.role_id)) {
  //   user_id = req.body?.user_id;
  //   clinic_id = req.body?.clinic_id;
  //   appointment_id = req.body?.appointment_id;
  // }

  try {
    // 1) Build filters
    let where = "1=1";
    const params = [];

    if (clinic_id) {
      where += " AND b.clinic_id = ?";
      params.push(clinic_id);
    }
    if (user_id) {
      where += " AND b.user_id = ?";
      params.push(user_id);
    }
    if (appointment_id) {
      where += " AND b.appointment_id = ?";
      params.push(appointment_id);
    }
    if (type) {
      where += " AND b.item_type = ?";
      params.push(type);
    }
    const [[recordq]] = await db.query(
      `SELECT COUNT(*) AS record_count
   FROM bills b
   LEFT JOIN appointments a ON b.appointment_id = a.id
   LEFT JOIN doctors ad ON a.doctor_id = ad.id
   LEFT JOIN users du ON ad.user_id = du.id
   LEFT JOIN users au ON au.id = b.user_id
   LEFT JOIN clinics c ON b.clinic_id = c.id
   WHERE ${where}`,
      params
    );
    // 2) Fetch bills
    const [bills] = await db.query(
      `SELECT b.id, b.bill_id, b.user_id, b.clinic_id, b.appointment_id,
              MAX(b.linked_appointment_ids) AS linked_appointment_ids,
              MAX(a.appointment_id) AS appointment_id,
              MAX(du.full_name) AS doctor_name,
               b.patient_name,
              MAX(c.clinic_name) AS clinic_name,
              MAX(c.currency) AS currency,
              b.amount,b.discount,b.discount_type,b.total_amount, b.paid_amount,
              b.notes,
              GREATEST(0, (COALESCE(b.amount, b.total_amount) - b.paid_amount)) AS due_amount,
              CASE
                WHEN b.status = 'discontinued' OR (COALESCE(b.amount, b.total_amount) = 0 AND b.paid_amount = 0) THEN 'discontinued'
                WHEN b.paid_amount = 0 THEN 'unpaid'
                WHEN b.paid_amount >= COALESCE(b.amount, b.total_amount) THEN 'paid'
                ELSE 'partial'
              END AS status,
              b.item_type,
              b.created_at,
              b.updated_at,
              GREATEST(
                b.created_at,
                COALESCE((SELECT MAX(bip.paid_at) FROM bill_item_payments bip WHERE bip.bill_id = b.id AND LOWER(bip.status) IN ('captured', 'paid')), '1970-01-01 00:00:00'),
                COALESCE((SELECT MAX(COALESCE(cp.payment_time, cp.created_at)) FROM clinic_payments_cashfree cp WHERE cp.bill_id = b.id AND cp.status IN ('SUCCESS', 'captured')), '1970-01-01 00:00:00')
              ) AS latest_activity_at
         FROM bills b
         LEFT JOIN appointments a ON b.appointment_id = a.id
         LEFT JOIN doctors ad ON a.doctor_id = ad.id
         LEFT JOIN users du ON ad.user_id = du.id
         LEFT JOIN users au ON au.id = b.user_id
         LEFT JOIN clinics c ON b.clinic_id = c.id
        WHERE ${where}
        GROUP BY b.id
        ORDER BY latest_activity_at DESC, b.id DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offsett]
    );

    if (bills.length === 0) {
      return res.status(200).json({ success: true, bills: [], page_count: 0 });
    }

    await enrichBillsWithAppointments(bills, db);

    const billIds = bills.map(b => b.id);

    // 3) Fetch bill items (treatments + medications)
    //     const [items] = await db.query(
    //       `SELECT bi.id, b.bill_id AS generated_bill_id, bi.bill_id,
    //               bi.item_id, bi.item_name, bi.item_type,
    //               bi.amount, bi.paid_amount,
    //               (bi.amount - bi.paid_amount) AS due_amount,
    //               CASE
    //                 WHEN bi.paid_amount = 0 THEN 'unpaid'
    //                 WHEN bi.paid_amount = bi.amount THEN 'paid'
    //                 ELSE 'partial'
    //               END AS status,
    //               bi.created_at,
    //               ut.status AS treatment_status
    //          FROM bill_items bi
    //          LEFT JOIN bills b ON bi.bill_id = b.id
    //          LEFT JOIN user_treatments ut 
    //                 ON bi.item_type = 'treatment' AND bi.item_id = ut.id
    //          LEFT JOIN treatment_medications tm 
    //                 ON bi.item_type = 'medication' AND bi.item_id = tm.id
    //         WHERE bi.bill_id IN (?)`,
    //       [billIds]
    //     );
    //     const normalizedItems = items.map(item => {
    //   if (item.item_type === 'treatment') {
    //     return {
    //       id:item.id,
    //       generated_bill_id:item.generated_bill_id,
    //       bill_id: item.bill_id,
    //       amount: item.amount,
    //       paid_amount: item.paid_amount,
    //       due_amount: item.due_amount,
    //       status: item.status,
    //       created_at: item.created_at,
    //       treatment_id: item.item_id,
    //       treatment_name: item.item_name,
    //       treatment_status: item.treatment_status,
    //     };
    //   } else {
    //     return {
    //       id:item.id,
    //       generated_bill_id:item.generated_bill_id,
    //       bill_id: item.bill_id,
    //       amount: item.amount,
    //       paid_amount: item.paid_amount,
    //       due_amount: item.due_amount,
    //       status: item.status,
    //       created_at: item.created_at,
    //       medication_id: item.item_id,
    //       medication_name: item.item_name,
    //     };
    //   }
    // });
    //console.log("Normalized Items:", normalizedItems);
    // 4) Fetch bill item payments
    let billItemPayments = [];
    if (billIds.length > 0) {
      [billItemPayments] = await db.query(                    
        `SELECT id, bill_id, amount, razorpay_payment_id, paid_at, paid_at AS created_at, status 
         FROM bill_item_payments 
         WHERE bill_id IN (?) AND LOWER(status) IN ('captured', 'paid')
         ORDER BY paid_at DESC, id DESC`,
        [billIds]
      );
    }

    const paymentsByBill = billItemPayments.reduce((acc, payment) => {
      acc[payment.bill_id] = acc[payment.bill_id] || [];
      if (payment.paid_at) payment.paid_at = toUtcIsoString(payment.paid_at);
      if (payment.created_at) payment.created_at = toUtcIsoString(payment.created_at);
      acc[payment.bill_id].push(payment);
      return acc;
    }, {});

    // 7) Attach items to bills & calculate pending stats
    let total_pending_amount = 0;
    let pending_bills_count = 0;

    const result = bills.map(bill => {
      total_pending_amount += Number(bill.due_amount || 0);

      if (bill.status === "unpaid" || bill.status === "partial") {
        pending_bills_count++;
      }

      return {
        ...bill,
        payments: paymentsByBill[bill.id] || [] 
      };
    });

    return res.json({
      success: true,
      page_count: recordq ? recordq.record_count ? Math.ceil(recordq.record_count / limit) : 0 : 0,
      total_pending_amount,
      pending_bills_count,
      bills: result,
    });
  } catch (error) {
    console.error("  getBills error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }
};

const getBillItemsByBillId = async (req, res, next) => {
  const currentUser = req.user;
  let user_id, appointment_id, clinic_id;


  const { bill_id, type, email } = req.body;

  if (!bill_id) {
    return res.status(400).json({ success: false, message: "Bill id is required" });
  }
  if (type === "email" && !email) {
    return res.status(400).json({ success: false, message: "Email is required" });
  }
  try {



    const [bills] = await db.query(
      `SELECT b.id, b.bill_id, b.user_id, b.clinic_id, b.appointment_id,
              MAX(b.linked_appointment_ids) AS linked_appointment_ids,
              MAX(a.appointment_id) AS appointment_id,
              MAX(du.full_name) AS doctor_name,
               b.patient_name,
              MAX(c.clinic_name) AS clinic_name,
              MAX(c.currency) AS currency,
              MAx(c.clinic_logo) AS clinic_logo,
              MAX(c.clinic_location) AS clinic_address,
              MAX(c.email) AS clinic_email,
              MAX(c.phone_country_code) AS clinic_phone_country_code,
              MAX(c.mobile_number) AS clinic_phone_number,
              b.amount,b.discount,b.discount_type,b.total_amount, b.paid_amount,
              b.notes,
              GREATEST(0, (COALESCE(b.amount, b.total_amount) - b.paid_amount)) AS due_amount,
              CASE
                WHEN b.status = 'discontinued' OR (COALESCE(b.amount, b.total_amount) = 0 AND b.paid_amount = 0) THEN 'discontinued'
                WHEN b.paid_amount = 0 THEN 'unpaid'
                WHEN b.paid_amount >= COALESCE(b.amount, b.total_amount) THEN 'paid'
                ELSE 'partial'
              END AS status,
              b.item_type,
              b.created_at
         FROM bills b
         LEFT JOIN appointments a ON b.appointment_id = a.id
         LEFT JOIN doctors ad ON a.doctor_id = ad.id
         LEFT JOIN users du ON ad.user_id = du.id
         LEFT JOIN users au ON au.id = b.user_id
         LEFT JOIN clinics c ON b.clinic_id = c.id
        WHERE b.id=?
        GROUP BY b.id
        ORDER BY b.created_at DESC`,
      [bill_id]
    );

    if (bills.length === 0) {
      return res.json({ success: true, bills: [] });
    }
    await enrichBillsWithAppointments(bills, db);
    let bill = bills[0];

    if (currentUser.role_id === 7 && (currentUser.id !== bill.user_id)) {
      return res.status(200).json({ success: false, message: "bill not found for this user" })
    }
    if ([2, 3, 4, 5].includes(currentUser.role_id) && (currentUser.branch_id !== bill.clinic_id)) {
      return res.status(200).json({ success: false, message: "bill not found for this clinic" })
    }
    const billIds = bills.map(b => b.id);


    const [items] = await db.query(
      `SELECT bi.id, b.bill_id AS generated_bill_id, bi.bill_id,
              bi.item_id, bi.item_name, bi.item_type,
              bi.amount, bi.paid_amount,
              (bi.amount - bi.paid_amount) AS due_amount,
              CASE
                WHEN bi.paid_amount = 0 THEN 'unpaid'
                WHEN bi.paid_amount = bi.amount THEN 'paid'
                ELSE 'partial'
              END AS status,
              bi.created_at,
              ut.status AS treatment_status
         FROM bill_items bi
         LEFT JOIN bills b ON bi.bill_id = b.id
         LEFT JOIN user_treatments ut 
                ON bi.item_type = 'treatment' AND bi.item_id = ut.id
         LEFT JOIN treatment_medications tm 
                ON bi.item_type = 'medication' AND bi.item_id = tm.id
        WHERE bi.bill_id IN (?)`,
      [billIds]
    );
    const normalizedItems = items.map(item => {
      if (item.item_type === 'treatment') {
        return {
          id: item.id,
          generated_bill_id: item.generated_bill_id,
          bill_id: item.bill_id,
          amount: item.amount,
          paid_amount: item.paid_amount,
          due_amount: item.due_amount,
          status: item.status,
          created_at: toUtcIsoString(item.created_at),
          treatment_id: item.item_id,
          treatment_name: item.item_name,
          treatment_status: item.treatment_status,
        };
      } else {
        return {
          id: item.id,
          generated_bill_id: item.generated_bill_id,
          bill_id: item.bill_id,
          amount: item.amount,
          paid_amount: item.paid_amount,
          due_amount: item.due_amount,
          status: item.status,
          created_at: toUtcIsoString(item.created_at),
          medication_id: item.item_id,
          medication_name: item.item_name,
        };
      }
    });
    //console.log("Normalized Items:", normalizedItems);

    const billItemIds = normalizedItems.map(i => i.id);
    let billItemPayments = [];
    if (billIds.length > 0) {
      [billItemPayments] = await db.query(
        `SELECT id, bill_id, amount, razorpay_payment_id, paid_at, paid_at AS created_at, status FROM bill_item_payments WHERE bill_id IN (?) AND LOWER(status) IN ('captured', 'paid') ORDER BY paid_at DESC, id DESC`,
        [billIds]
      );
    }


    const paymentsByBill = billItemPayments.reduce((acc, payment) => {
      acc[payment.bill_id] = acc[payment.bill_id] || [];
      if (payment.paid_at) payment.paid_at = toUtcIsoString(payment.paid_at);
      if (payment.created_at) payment.created_at = toUtcIsoString(payment.created_at);
      acc[payment.bill_id].push(payment);
      return acc;
    }, {});
    // normalizedItems.forEach(item => {
    //   item.payments = paymentsByItem[item.id] || [];
    // });


    const itemsByBill = normalizedItems.reduce((acc, item) => {
      acc[item.bill_id] = acc[item.bill_id] || [];
      acc[item.bill_id].push(item);
      return acc;
    }, {});


    // let total_pending_amount = 0;
    // let pending_bills_count = 0;

    const result = bills.map(bill => {
      const billItems = itemsByBill[bill.id] || [];
      //   total_pending_amount += Number(bill.due_amount || 0);



      const billPayments = paymentsByBill[bill.id] || [];
      const has_pending_approval = billPayments.some(
        (p) => String(p.settlement_status || "").toLowerCase() === "pending_approval"
      );

      return {
        ...bill,
        has_pending_approval,
        items: billItems,
        payments: billPayments
      };
    });

    if (type === "email" && email) {
      res.status(200).json({
        success: true,
        message: `Bill emailed successfully to ${email}`,
      });
      (async () => {
        try {
          const bill = result[0];
          const pdfPath = await generateBillPDF(result[0]);
          const pdfContent = fs.readFileSync(pdfPath).toString("base64");

          await sendEmail({
            to: email,
            subject: `Your Bill – ${bill.clinic_name}`,
            htmlContent: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
          <p>Hello, </p>
          <p>Please find your attached bill (Bill ID: <strong>${bill.bill_id}</strong>).</p>

          <ul>
            <li><strong>Total Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</li>
            <li><strong>Paid:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</li>
            <li><strong>Due:</strong> ₹${(
                Number(bill.total_amount) - Number(bill.paid_amount)
              ).toFixed(2)}</li>
            <li><strong>Status:</strong> ${bill.status.toUpperCase()}</li>
          </ul>

          <p>We appreciate your trust in our services.</p>

          <p><strong>For assistance, contact:</strong><br>
            <strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
            <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">
              ${process.env.BREVO_SUPPORT_EMAIL}</a>
          </p>

          <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
        </div>
      `,
            attachments: [
              {
                name: `${bill.bill_id}.pdf`,
                content: pdfContent,
              },
            ],
          });

          if (pdfPath && fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
          // clean up file

        } catch (error) {
          console.error("  Email sending error:", error);
          // return res.status(500).json({ success: false, message: "Email sending failed" });
        }
      })();
      return;
    }
    else if (type === "download") {
      try {
        const pdfPath = await generateBillPDF(result[0]);
        res.download(pdfPath, `${result[0].bill_id}.pdf`, (err) => {
          if (err) console.error("Download error:", err);
          fs.unlink(pdfPath, () => { });
        });
      } catch (error) {
        console.error("  PDF generation error:", error);
        next(error);
      }
    } else if (type === "preview") {
      try {
        const pdfPath = await generateBillPDF(result[0]);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `inline; filename=${result[0].bill_id}.pdf`
        );
        const stream = fs.createReadStream(pdfPath);
        stream.pipe(res);
        stream.on("end", () => fs.unlink(pdfPath, () => { }));
      } catch (error) {
        console.error("  PDF preview error:", error);
        next(error);
      }
    }
    else {
      return res.status(200).json({
        success: true,
        // total_pending_amount,
        //pending_bills_count,
        bills: result,
      });
    }
  } catch (error) {
    console.error("  getBills error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }

};

const getclinicsinbillsforpatinet = async (req, res, next) => {
  const currentUser = req.user;
  let user_id;

  user_id = currentUser.id;

  try {
    let query = `SELECT DISTINCT(b.clinic_id),c.clinic_name FROM bills b
         LEFT JOIN clinics c ON b.clinic_id = c.id`;
    if (currentUser.role_id === 7) {
      query += ` WHERE b.user_id=?`;
    }

    const [getclinics] = await db.query(query, [user_id]);
    return res.status(200).json({
      success: true, message: 'clinics fetched successfully',
      clinics: getclinics.length > 0 ? getclinics : []
    })
  } catch (error) {
    console.error("  getClinics error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }
};


const getBillPayments = async (req, res, next) => {
  const bill_id = req.body?.bill_id;

  if (req.user.role_id !== 7) {
    return res.status(404).json({ success: false, message: "Unauthorized role" });
  }
  try {
    let query = `SELECT bip.id as Bill_item_payment_id, cp.id,bip.bill_id,cp.payment_id,cp.amount,cp.bank_reference_id,
              cp.currency,cp.payment_group,cp.payment_method,cp.error_details,
              cp.payment_time AS payment_initiated_time,cp.payment_captured_time,cp.status AS payment_status,
              b.bill_id AS generated_bill_id,b.patient_name,b.notes
         FROM bill_item_payments bip
         JOIN clinic_payments_cashfree cp 
           ON bip.bill_id = cp.bill_id 
          AND bip.payment_id = cp.id
          JOIN bills b ON bip.bill_id=b.id
        WHERE b.user_id=?`
    let params = [req.user.id];

    if (bill_id) {
      query += ` AND b.id =? `
      params.push(bill_id);
    }
    query += ` ORDER BY cp.created_at DESC `;
    if (!bill_id) {
      query += ` LIMIT 4 `
    }
    const [billItemPayments] = await db.query(query, params);
    if (billItemPayments.length === 0) {
      return res.json({ success: true, payments: [] });
    }
    const finalpay = billItemPayments.map(item => {
      let obj = {
        ...item,
      }
      obj.payment_captured_time = obj.payment_captured_time ? convertToIndiaTime(obj.payment_captured_time) : null;
      if (obj.payment_group) {
        obj.payment_group = obj.payment_group
          .split("_")
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ");
      }

      return {
        ...obj,
      }
    })
    return res.json({
      success: true,
      payments: finalpay
    });
  } catch (error) {
    console.error("  getBillPayments error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }
};


const getAllBills = async (req, res, next) => {
  const currentUser = req.user;
  let user_id, appointment_id, clinic_id;
  const type = req.body?.type;
  const { search, status, date_range, limit = 10, offset = 1 } = req.body

  const offsett = (offset - 1) * limit;
  if ([1, 6, 8].includes(currentUser.role_id)) {
    clinic_id = req.body ? req.body.clinic_id ? req.body.clinic_id : null : null;
    user_id = req.body?.user_id;
    appointment_id = req.body?.appointment_id;
  }
  else if ([2, 3, 4, 5].includes(currentUser.role_id)) {
    clinic_id = currentUser.branch_id;
    user_id = req.body?.user_id;
    appointment_id = req.body?.appointment_id;
  }
  else if (currentUser.role_id === 7) {
    user_id = req.body?.user_id || currentUser.id;
    clinic_id = req.body?.clinic_id;
    appointment_id = req.body?.appointment_id;
  }
  else {
    return res.status(404).json({ success: false, message: "Unauthorized role" });
  }
  const pdfType = req.body?.action;
  const email = req.body?.email;
  if (pdfType === "email" && !email) {
    return res.status(400).json({ success: false, message: "Email is required" });
  }
  try {
    /* =========================================================================
     * FETCH ALL DISTINCT BILLS
     * Returns all distinct bills generated for the patient/appointment cleanly,
     * allowing each bill to be viewed, updated, or have its Case Sheet filled.
     * ========================================================================= */
    let where = "1=1";
    const params = [];

    if (clinic_id) {
      where += " AND b.clinic_id = ?";
      params.push(clinic_id);
    }
    if (user_id) {
      where += " AND b.user_id = ?";
      params.push(user_id);
    }
    if (appointment_id && !user_id) {
      where += " AND (b.appointment_id = ? OR b.appointment_id = (SELECT id FROM appointments WHERE appointment_id = ? LIMIT 1))";
      params.push(appointment_id, appointment_id);
    }
    if (type) {
      where += " AND b.item_type = ?";
      params.push(type);
    }
    if (status) {
      where += " AND b.status = ?";
      params.push(status);
    }
    if (search) {
      where += ` AND (
        c.clinic_name LIKE ? OR
        au.full_name LIKE ? OR
        b.bill_id LIKE  ?
      ) `;
      const likeSearch = `%${search}%`;
      params.push(
        likeSearch,
        likeSearch,
        likeSearch
      );
    }
    const settlement_status = req.body?.settlement_status;
    if (settlement_status === "pending_approval") {
      where += ` AND EXISTS (
        SELECT 1 FROM bill_item_payments bip2
        JOIN clinic_payments_cashfree cp2 ON cp2.id = bip2.payment_id
        WHERE bip2.bill_id = b.id AND cp2.settlement_status = 'pending_approval'
      )`;
    } else if (currentUser.role_id === 1 && !user_id) {
      where += ` AND NOT EXISTS (
        SELECT 1 FROM bill_item_payments bip2
        JOIN clinic_payments_cashfree cp2 ON cp2.id = bip2.payment_id
        WHERE bip2.bill_id = b.id AND b.item_type = 'treatment' AND cp2.settlement_status = 'pending_approval'
      )`;
    }
    let startDate, endDate;
    if (date_range) {
      const IST_OFFSET = 5.5 * 60 * 60 * 1000; // +05:30 in ms
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today": {
            const ist = new Date(today.getTime() + IST_OFFSET);
            startDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate()));
            endDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate() + 1));
            break;
          }
          case "this_week": {
            const ist = new Date(today.getTime() + IST_OFFSET);
            const day = ist.getDay() || 7;
            startDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate() - day + 1));
            endDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate() - day + 7));
            break;
          }
          case "next_week": {
            const ist = new Date(today.getTime() + IST_OFFSET);
            const day = ist.getDay() || 7;
            startDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate() - day + 8));
            endDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), ist.getDate() - day + 14));
            break;
          }
          case "this_month": {
            const ist = new Date(today.getTime() + IST_OFFSET);
            startDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), 1));
            endDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth() + 1, 1));
            break;
          }
          case "last_month": {
            const ist = new Date(today.getTime() + IST_OFFSET);
            startDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth() - 1, 1));
            endDate = new Date(Date.UTC(ist.getFullYear(), ist.getMonth(), 1));
            break;
          }
          default:
            return res.status(400).json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }

      where += ` AND (
        (b.created_at BETWEEN ? AND ?)
        OR EXISTS (
          SELECT 1 FROM bill_item_payments bip_f
          WHERE bip_f.bill_id = b.id 
            AND LOWER(bip_f.status) IN ('captured', 'paid') 
            AND bip_f.paid_at BETWEEN ? AND ?
        )
        OR EXISTS (
          SELECT 1 FROM clinic_payments_cashfree cp_f
          WHERE cp_f.bill_id = b.id 
            AND cp_f.status IN ('SUCCESS', 'captured') 
            AND COALESCE(cp_f.payment_time, cp_f.created_at) BETWEEN ? AND ?
        )
      )`;
      params.push(
        `${startDate} 00:00:00`, `${endDate} 23:59:59`,
        `${startDate} 00:00:00`, `${endDate} 23:59:59`,
        `${startDate} 00:00:00`, `${endDate} 23:59:59`
      );
      console.log(startDate, endDate)
    }
    const countParams = [...params];
    const [[recordcount]] = await db.query(`SELECT COUNT(DISTINCT b.id) AS record_count,
      SUM(COALESCE(b.amount, b.total_amount)) AS total_billing_amount,
      SUM(b.paid_amount) AS total_payments_received,
      SUM(GREATEST(0, COALESCE(b.amount, b.total_amount) - b.paid_amount))  AS total_pending_amount,
      COUNT(CASE WHEN b.status IN ('unpaid','partially_paid') AND COALESCE(b.amount, b.total_amount) > 0 THEN b.id END) AS pending_bills_count,
      (SELECT COUNT(DISTINCT bip3.bill_id)
       FROM bill_item_payments bip3
       JOIN clinic_payments_cashfree cp3 ON cp3.id = bip3.payment_id
       WHERE cp3.settlement_status = 'pending_approval') AS pending_approvals_count
         FROM bills b
         LEFT JOIN appointments a ON b.appointment_id = a.id
         LEFT JOIN doctors ad ON a.doctor_id = ad.id
         LEFT JOIN users du ON ad.user_id = du.id
         LEFT JOIN users au ON a.user_id = au.id
         LEFT JOIN clinics c ON b.clinic_id = c.id
        WHERE ${where}
        `,
      countParams);
    let query = `SELECT b.id, b.bill_id, b.user_id, b.clinic_id, b.appointment_id,
              MAX(b.linked_appointment_ids) AS linked_appointment_ids,
              MAX(a.appointment_id) AS appointment_id,
              MAX(du.full_name) AS doctor_name,
              b.patient_name,
              MAX(c.clinic_name) AS clinic_name,
              MAX(c.clinic_logo) AS clinic_logo  ,
              MAX(c.clinic_location) AS clinic_location  ,
              MAX(c.clinic_zip_code) AS clinic_zip_code  ,
              MAX(c.clinic_state) AS clinic__state  ,
              MAX(c.clinic_country) AS clinic_country,
              MAX(c.email) AS clinic_email,
              MAX(c.currency) AS currency,
              b.amount,b.discount,b.discount_type,b.total_amount, b.paid_amount,
              b.notes,
              GREATEST(0, (COALESCE(b.amount, b.total_amount) - b.paid_amount)) AS due_amount,
              CASE
                WHEN b.status = 'discontinued' OR (COALESCE(b.amount, b.total_amount) = 0 AND b.paid_amount = 0) THEN 'discontinued'
                WHEN b.paid_amount = 0 THEN 'unpaid'
                WHEN b.paid_amount >= COALESCE(b.amount, b.total_amount) THEN 'paid'
                ELSE 'partial'
              END AS status,
              b.item_type,
              b.created_at,
              b.updated_at,
              b.commission_percent,
              b.super_admin_share,
              b.clinic_share,
              GREATEST(
                b.created_at,
                COALESCE((SELECT MAX(bip.paid_at) FROM bill_item_payments bip WHERE bip.bill_id = b.id AND LOWER(bip.status) IN ('captured', 'paid')), '1970-01-01 00:00:00'),
                COALESCE((SELECT MAX(COALESCE(cp.payment_time, cp.created_at)) FROM clinic_payments_cashfree cp WHERE cp.bill_id = b.id AND cp.status IN ('SUCCESS', 'captured')), '1970-01-01 00:00:00')
              ) AS latest_activity_at
         FROM bills b
         LEFT JOIN appointments a ON b.appointment_id = a.id
         LEFT JOIN doctors ad ON a.doctor_id = ad.id
         LEFT JOIN users du ON ad.user_id = du.id
         LEFT JOIN users au ON b.user_id = au.id
         LEFT JOIN clinics c ON b.clinic_id = c.id
        WHERE ${where}
        GROUP BY b.id
        ORDER BY latest_activity_at DESC, b.id DESC`;
    if (!pdfType) {
      query += ` 
        LIMIT ? OFFSET ?`
      params.push(limit, offsett)
    }
    const [bills] = await db.query(query, params);

    if (bills.length === 0) {
      if (pdfType) {
        return res.json({ success: true, bills: [], message: `No data to ${pdfType}` });
      }
      return res.json({ success: true, bills: [] });
    }

    await enrichBillsWithAppointments(bills, db);

    const billIds = bills.map(b => b.id);


    const [items] = await db.query(
      `SELECT bi.id, b.bill_id AS generated_bill_id, bi.bill_id,
              bi.item_id, bi.item_name, bi.item_type,
              bi.amount,
              bi.created_at,
              ut.status AS treatment_status,ut.treatment_id
         FROM bill_items bi
         LEFT JOIN bills b ON bi.bill_id = b.id
         LEFT JOIN user_treatments ut 
                ON bi.item_type = 'treatment' AND bi.item_id = ut.id
         LEFT JOIN treatment_medications tm 
                ON bi.item_type = 'medication' AND bi.item_id = tm.id
        WHERE bi.bill_id IN (?)`,
      [billIds]
    );
    const normalizedItems = items.map(item => {
      if (item.item_type === 'treatment') {
        return {
          id: item.id,
          generated_bill_id: item.generated_bill_id,
          bill_id: item.bill_id,
          amount: item.amount,
          created_at: toUtcIsoString(item.created_at),
          treatment_id: item.treatment_id,
          treatment_name: item.item_name,
          treatment_status: item.treatment_status,
        };
      } else {
        return {
          id: item.id,
          generated_bill_id: item.generated_bill_id,
          bill_id: item.bill_id,
          amount: item.amount,
          created_at: toUtcIsoString(item.created_at),
          medication_id: item.item_id,
          medication_name: item.item_name,
        };
      }
    });

    const billItemIds = normalizedItems.map(i => i.id);



    const itemsByBill = normalizedItems.reduce((acc, item) => {
      acc[item.bill_id] = acc[item.bill_id] || [];
      acc[item.bill_id].push(item);
      return acc;
    }, {});


    let billItemPayments = [];
    if (billIds.length > 0) {
      [billItemPayments] = await db.query(
        `SELECT 
           bip.id, bip.bill_id, bip.amount, bip.razorpay_payment_id, bip.paid_at, bip.paid_at AS created_at, bip.status,
           MAX(cp.id) AS clinic_payment_id,
           MAX(cp.settlement_status) AS settlement_status,
           MAX(cp.super_admin_share) AS super_admin_share,
           MAX(cp.clinic_share) AS clinic_share,
           MAX(cp.commission_percent) AS payment_commission_percent,
           MAX(cp.eligible_settlement_date) AS eligible_settlement_date,
           MAX(cp.payout_id) AS payout_id,
           MAX(ca.bank_account_number) AS bank_account_number,
           MAX(ca.bank_ifsc) AS bank_ifsc
         FROM bill_item_payments bip
         LEFT JOIN clinic_payments_cashfree cp 
           ON (bip.razorpay_payment_id = cp.id OR bip.payment_id = cp.id OR (bip.bill_id = cp.bill_id AND cp.status = 'SUCCESS'))
         LEFT JOIN cashfree_clinic_accounts ca
           ON cp.clinic_id = ca.clinic_id
         WHERE bip.bill_id IN (?) AND LOWER(bip.status) IN ('captured', 'paid')
         GROUP BY bip.id
         ORDER BY bip.paid_at DESC, bip.id DESC`,
        [billIds]
      );
    }
    const seenPaymentKeys = new Set();
    const paymentsByBill = billItemPayments.reduce((acc, p) => {
      acc[p.bill_id] = acc[p.bill_id] || [];
      const key = `${p.bill_id}-${p.id || p.razorpay_payment_id || p.clinic_payment_id}`;
      if (!seenPaymentKeys.has(key)) {
        seenPaymentKeys.add(key);
        if (p.paid_at) p.paid_at = toUtcIsoString(p.paid_at);
        if (p.created_at) p.created_at = toUtcIsoString(p.created_at);
        acc[p.bill_id].push(p);
      }
      return acc;
    }, {});

    let total_billing_amount = 0;
    let total_pending_amount = 0;
    let pending_bills_count = 0;
    let total_super_admin_share = 0;
    let total_payments_received = 0;

    const result = bills.map(bill => {
      const billItems = itemsByBill[bill.id] || [];
      total_billing_amount += Number(bill.total_amount || 0);
      total_pending_amount += Number(bill.due_amount || 0);
      total_payments_received += Number(bill.paid_amount || 0);
      total_super_admin_share += Number(bill.super_admin_share || 0);
      if (bill.status === "unpaid" || bill.status === "partial") {
        pending_bills_count++;
      }

      const billPayments = paymentsByBill[bill.id] || [];
      const has_pending_approval = billPayments.some(
        (p) => String(p.settlement_status || "").toLowerCase() === "pending_approval"
      );

      return {
        ...bill,
        has_pending_approval,
        items: billItems,
        payments: billPayments
      };
    });

    if (["download", "email", "preview"].includes(pdfType)) {
      try {
        //   Generate PDF file (you’ll use your own helper)
        const pdfPath = await generateBillsPDF({
          bills: result,
          total_billing_amount: recordcount.total_billing_amount,
          total_payments_received: recordcount.total_payments_received,
          total_pending_amount: recordcount.total_pending_amount,
          pending_bills_count: recordcount.pending_bills_count,
        });
        //  console.log("total_billing_amount",total_billing_amount)

        if (pdfType === "download") {
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename=${date_range ? startDate + "_" + endDate : "bills"}.pdf`
          );

          const fileStream = fs.createReadStream(pdfPath);
          fileStream.pipe(res);

          fileStream.on("end", () => {
            console.log("  PDF download complete. Cleaning up...");
            fs.unlink(pdfPath, () => { });
          });

          return; //   prevent further response
        }

        if (pdfType === "email" && email) {
          res.json({
            success: true,
            message: "Your Email will be sent shortly",
          });

          // Background task
          setImmediate(async () => {
            try {
              const pdfContent = fs.readFileSync(pdfPath).toString("base64");

              await sendEmail({
                to: email,
                subject: `Billing Report`,
                htmlContent: `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <p>Hello,</p>
            <p>Please find your attached billing report.</p>
            <p><strong>For assistance, contact:</strong><br>
            <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
            <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
            
            <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
          </div>
        `,
                attachments: [
                  {
                    name: `${date_range ? startDate + "_" + endDate : "bills"}.pdf`,
                    content: pdfContent,
                    contentType: "application/pdf"
                  },
                ],
              });

              console.log("  Email sent in background to", email);

            } catch (err) {
              console.error("  Email sending failed:", err);

            } finally {
              fs.unlink(pdfPath, () => { }); //   delete only after sending
            }
          });

          return;
        }

        if (pdfType === "preview") {
          console.log("  Preview requested. PDF path:", pdfPath);

          if (!fs.existsSync(pdfPath)) {
            console.error("  PDF not found:", pdfPath);
            return res.status(404).send("PDF not found");
          }

          const stats = fs.statSync(pdfPath);
          console.log("  PDF size:", stats.size, "bytes");

          res.writeHead(200, {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename=${date_range ? startDate + "_" + endDate : "bills"}.pdf`,
            "Content-Length": stats.size,
          });

          const stream = fs.createReadStream(pdfPath);
          stream.pipe(res);

          stream.on("end", () => {
            console.log("  PDF preview complete. Cleaning up...");
            setTimeout(() => fs.unlink(pdfPath, () => { }), 1000);
          });

          stream.on("error", (err) => {
            console.error("  PDF stream error:", err);
            if (!res.headersSent) res.status(500).end("Error streaming PDF");
          });

          return; //   Prevent double response
        }
      } catch (err) {
        console.error("  Error in PDF generation/email/preview:", err);
        if (!res.headersSent) next(err);
        return;
      }
    }

    return res.json({
      success: true,
      total_page_count: recordcount.record_count ? Math.ceil(recordcount.record_count / limit) : 0,
      total_billing_amount: Number(recordcount.total_billing_amount) || 0,
      total_payments_received: Number(recordcount.total_payments_received) || 0,
      total_pending_amount: Number(recordcount.total_pending_amount) || 0,
      pending_bills_count: Number(recordcount.pending_bills_count) || 0,
      pending_approvals_count: Number(recordcount.pending_approvals_count) || 0,
      bills: result,
    });
  } catch (error) {
    console.error("  getBills error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }
};

const getallBillPayments = async (req, res, next) => {
  const bill_id = req.body?.bill_id;

  if (![1, 2, 3, 4, 5, 6, 8].includes(req.user.role_id)) {
    return res.status(404).json({ success: false, message: "Unauthorized role" });
  }
  let clinic_id = [2, 3, 4, 5].includes(req.user.role_id) ? req.user.branch_id : req.body?.clinic_id;
  try {
    let query = `SELECT bip.id as Bill_item_payment_id, cp.id,bip.bill_id,cp.payment_id,cp.amount,cp.bank_reference_id,
              cp.currency,cp.payment_group,cp.payment_method,cp.error_details,
              cp.payment_time AS payment_initiated_time,cp.payment_captured_time,cp.status AS payment_status,
              cp.settlement_status,cp.eligible_settlement_date,cp.commission_percent,cp.super_admin_share,cp.clinic_share,
              b.notes, b.bill_id AS generated_bill_id, b.patient_name
         FROM bill_item_payments bip
         JOIN clinic_payments_cashfree cp 
           ON bip.bill_id = cp.bill_id 
          AND bip.payment_id = cp.id
          JOIN bills b ON bip.bill_id=b.id
          `;
    let params = [];
    if (clinic_id || bill_id) {
      query += ` WHERE `;
    }
    if (bill_id) {
      query += ` b.id=? `
      params.push(bill_id);
    }
    if (clinic_id && bill_id) {
      query += ` AND  `;
    }
    if (clinic_id) {
      query += `  b.clinic_id=?  `;
      params.push(clinic_id);
    }
    if (req.user.role_id === 4) {
      query += ` AND b.created_by=?  `;
      params.push(req.user.id);
    }
    query += `  ORDER BY cp.created_at DESC`;
    if (!bill_id) {
      query += ` LIMIT 4`;
    }
    const [billItemPayments] = await db.query(query, params);
    if (billItemPayments.length === 0) {
      return res.json({ success: true, payments: [] });
    }

    const paymentIds = billItemPayments.map(item => item.razorpay_payment_id);
    let settlements = [];
    if (paymentIds.length > 0) {
      [settlements] = await db.query(
        `SELECT * FROM settlements WHERE payment_id IN (?)`,
        [paymentIds]
      );
    }


    const settlementsByPayment = settlements.reduce((acc, s) => {
      acc[s.payment_id] = acc[s.payment_id] || [];
      acc[s.payment_id].push(s);
      return acc;
    }, {});


    const finalpay = billItemPayments.map(item => {
      let obj = {
        ...item,
      }
      obj.payment_captured_time = obj.payment_captured_time ? convertToIndiaTime(obj.payment_captured_time) : null;
      if (obj.payment_group) {
        obj.payment_group = obj.payment_group
          .split("_")
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ");
      }
      return {
        ...obj,
      }
    })
    return res.json({
      success: true,
      payments: finalpay
    });
  } catch (error) {
    console.error("  getBillPayments error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Server error" });
  }
};
const generateInvoice = async (req, res, next) => {
  try {
    const { bill_id, payment_id, type, email } = req.body;

    if (!bill_id || !payment_id)
      return res.status(400).json({ error: "bill_id and payment_id required" });

    if (type === "email" && !email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const [billRows] = await db.query(
      `SELECT b.*, c.clinic_name, c.clinic_city, c.clinic_state, c.clinic_logo AS letter_head,
       c.clinic_location,c.email AS clinic_email,c.mobile_number AS clinic_mobile_number,c.phone_country_code AS clinic_phone_country_code,
              u.full_name, u.email, u.phone_number
       FROM bills b
       LEFT JOIN clinics c ON b.clinic_id = c.id
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.id = ?`,
      [bill_id]
    );

    const [paymentRowsAll] = await db.query(
      `SELECT * FROM clinic_payments_cashfree WHERE id = ?`,
      [payment_id]
    );
    const paymentRows = paymentRowsAll.map(obj => {
      let payment = {
        ...obj,
      }
      if (obj.payment_group) {
        payment.payment_group = obj.payment_group
          .split("_")
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ");
      }
      return payment;

    })
    if (!billRows.length || !paymentRows.length)
      return res.status(404).json({ error: "Not found" });

    const bill = billRows[0];
    const payment = paymentRows[0];


    if (type === "email") {

      res.status(200).json({
        success: true,
        message: `Bill emailed successfully to ${email}`,
      });

      (async () => {
        let pdfPath = null;
        let invoice_id = null;
        try {
          const bill = billRows[0];
          const payment = paymentRows[0];
          [pdfPath, invoice_id] = await generateInvoicePDF({ bill, payment });
          const pdfContent = fs.readFileSync(pdfPath).toString("base64");

          await sendEmail({
            to: email,
            subject: `Your Bill – ${bill.clinic_name}`,
            htmlContent: `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <p>Hello, </p>
            <p>Please find your attached invoice.</p>
            <ul>
             <li><strong>Transaction Amount:</strong> ₹${Number(payment.amount).toFixed(2)}</li>
              <li><strong>Total Bill Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</li>
              <li><strong>Paid:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</li>
              <li><strong>Due:</strong> ₹${(
                Number(bill.total_amount) - Number(bill.paid_amount)
              ).toFixed(2)}</li>
              <li><strong>Status:</strong> ${bill.status.toUpperCase()}</li>
            </ul>
            <p>We appreciate your trust in our services.</p>
            <p><strong>For assistance, contact:</strong><br>
              📞 ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
              📧 <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">
                ${process.env.BREVO_SUPPORT_EMAIL}</a>
            </p>
            
            <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
          </div>
        `,
            attachments: [{ name: `${invoice_id}.pdf`, content: pdfContent }],
          });


        }
        catch (error) {
          console.log("err generating ior sending pdf to email", error);
        }
        finally {
          if (pdfPath && fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
        }
      })();
      return;
    }

    if (type === "download") {
      const [pdfPath, invoice_id] = await generateInvoicePDF({ bill, payment });
      return res.download(pdfPath, `${invoice_id}.pdf`, (err) => {
        if (err) console.error("Download error:", err);
        fs.unlink(pdfPath, () => { }); // cleanup
      });
      //       res.setHeader(
      //   "Content-Disposition",
      //   `attachment; filename="${invoice_id}.pdf"`
      // );

      // return res.sendFile(pdfPath, (err) => {
      //   if (err) console.error("Send error:", err);
      //   fs.unlink(pdfPath, () => {});
      // });
    }

    if (type === "preview") {
      const [pdfPath, invoice_id] = await generateInvoicePDF({ bill, payment });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename=${invoice_id}.pdf`);
      const stream = fs.createReadStream(pdfPath);
      stream.pipe(res);
      stream.on("end", () => fs.unlink(pdfPath, () => { }));
      return; // important to stop further execution
    }

    return res.status(400).json({ success: false, message: "Invalid type" });

  } catch (error) {
    console.error("  generateInvoice Error:", error);
    next(error);
  }
};

const addAmountToBill = async (req, res, next) => {
  const currentUser = req.user;
  const { bill_id, additional_amount, appointment_id, notes } = req.body;

  if (!bill_id || additional_amount === undefined || additional_amount === null) {
    return res.status(400).json({ success: false, message: "bill_id and additional_amount are required" });
  }

  const addAmt = Number(additional_amount);
  if (isNaN(addAmt) || addAmt <= 0) {
    return res.status(400).json({ success: false, message: "additional_amount must be greater than 0" });
  }

  const conn = await db.getConnection();
  try {
    const [[bill]] = await conn.query(`SELECT * FROM bills WHERE id = ?`, [bill_id]);
    if (!bill) {
      conn.release();
      return res.status(404).json({ success: false, message: "Bill not found" });
    }

    if (bill.status === 'discontinued' || bill.status === 'cancelled') {
      conn.release();
      return res.status(400).json({ success: false, message: "Cannot add amount to a discontinued or cancelled bill" });
    }

    await conn.beginTransaction();

    const currentTotal = Number(bill.total_amount || bill.amount || 0);
    const currentAmount = Number(bill.amount || bill.total_amount || 0);
    const currentPaid = Number(bill.paid_amount || 0);

    const newTotalAmount = currentTotal + addAmt;
    const newAmount = currentAmount + addAmt;

    const commissionPercent = Number(bill.commission_percent || 0);
    const superAdminShare = (newAmount * commissionPercent) / 100;
    const clinicShare = newAmount - superAdminShare;

    let newStatus = 'unpaid';
    if (currentPaid >= newAmount) {
      newStatus = 'paid';
    } else if (currentPaid > 0) {
      newStatus = 'partially_paid';
    }

    let updatedNotes = bill.notes ? String(bill.notes).trim() : '';
    const noteText = notes ? String(notes).trim() : '';
    if (noteText) {
      updatedNotes = updatedNotes
        ? `${updatedNotes} | ${noteText} (+₹${addAmt})`
        : `${noteText} (+₹${addAmt})`;
    }

    let resolvedApptId = null;
    if (appointment_id) {
      const [[foundAppt]] = await conn.query(
        `SELECT id, appointment_id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );
      if (foundAppt) {
        resolvedApptId = foundAppt.id;
      } else if (!isNaN(Number(appointment_id)) && Number(appointment_id) > 0) {
        resolvedApptId = Number(appointment_id);
      }
    }

    let linkedIds = [];
    if (bill.linked_appointment_ids) {
      try {
        linkedIds = typeof bill.linked_appointment_ids === 'string'
          ? JSON.parse(bill.linked_appointment_ids)
          : bill.linked_appointment_ids;
        if (!Array.isArray(linkedIds)) linkedIds = [];
      } catch (e) { linkedIds = []; }
    }
    if (bill.appointment_id && !linkedIds.includes(Number(bill.appointment_id))) {
      linkedIds.push(Number(bill.appointment_id));
    }
    if (resolvedApptId && !linkedIds.includes(Number(resolvedApptId))) {
      linkedIds.push(Number(resolvedApptId));
    }
    const linkedIdsJson = linkedIds.length > 0 ? JSON.stringify(linkedIds) : null;
    const latestAppointmentId = resolvedApptId || bill.appointment_id;

    await conn.query(
      `UPDATE bills 
       SET total_amount = ?, amount = ?, super_admin_share = ?, clinic_share = ?, status = ?, notes = ?, appointment_id = ?, linked_appointment_ids = COALESCE(?, linked_appointment_ids)
       WHERE id = ?`,
      [newTotalAmount, newAmount, superAdminShare, clinicShare, newStatus, updatedNotes || null, latestAppointmentId, linkedIdsJson, bill_id]
    );

    await conn.commit();

    const [[updatedBill]] = await conn.query(
      `SELECT id, user_id, bill_id, clinic_id, appointment_id, linked_appointment_ids, total_amount, amount, paid_amount,
              GREATEST(0, (COALESCE(amount, total_amount) - paid_amount)) AS due_amount,
              status, created_at, item_type, notes
       FROM bills
       WHERE id = ?`,
      [bill_id]
    );

    if (updatedBill) {
      await enrichBillsWithAppointments([updatedBill], conn);
    }

    conn.release();
    return res.json({
      success: true,
      message: `Successfully added amount to bill. New total is ₹${newTotalAmount.toLocaleString()}.`,
      bill: updatedBill
    });
  } catch (error) {
    if (conn) {
      await conn.rollback();
      conn.release();
    }
    console.error("addAmountToBill error:", error);
    return res.status(500).json({ success: false, message: error.message || "Failed to update bill amount" });
  }
};

/**
 * Super Admin: Edit an unpaid or partially paid direct bill
 */
const editDirectBill = async (req, res) => {
  const currentUser = req.user;
  if (!currentUser || Number(currentUser.role_id) !== 1) {
    return res.status(403).json({ success: false, message: "Only Super Admin can edit bills" });
  }

  const { bill_id, total_amount, discount = 0, discount_type = null, notes } = req.body;
  if (!bill_id || total_amount === undefined || total_amount === null) {
    return res.status(400).json({ success: false, message: "bill_id and total_amount are required" });
  }

  const rawAmount = Number(total_amount);
  if (isNaN(rawAmount) || rawAmount <= 0) {
    return res.status(400).json({ success: false, message: "total_amount must be greater than 0" });
  }

  const discVal = Number(discount || 0);
  const discType = discount_type === "percentage" || discount_type === "amount" ? discount_type : null;
  if (isNaN(discVal) || discVal < 0) {
    return res.status(400).json({ success: false, message: "Invalid discount value" });
  }
  if (discType === "percentage" && discVal > 100) {
    return res.status(400).json({ success: false, message: "Percentage discount cannot exceed 100%" });
  }
  if (discType === "amount" && discVal > rawAmount) {
    return res.status(400).json({ success: false, message: "Discount amount cannot exceed total amount" });
  }

  let finalAmount = rawAmount;
  if (discType === "amount") {
    finalAmount = Math.max(0, rawAmount - discVal);
  } else if (discType === "percentage") {
    finalAmount = Math.max(0, rawAmount - (rawAmount * discVal) / 100);
  }
  finalAmount = Number(finalAmount.toFixed(2));

  const conn = await db.getConnection();
  try {
    const [[bill]] = await conn.query(`SELECT * FROM bills WHERE id = ?`, [bill_id]);
    if (!bill) {
      conn.release();
      return res.status(404).json({ success: false, message: "Bill not found" });
    }

    if (["paid", "discontinued", "cancelled"].includes(String(bill.status || "").toLowerCase())) {
      conn.release();
      return res.status(400).json({ success: false, message: `Cannot edit a ${bill.status} bill` });
    }

    const [[itemCountRow]] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM bill_items WHERE bill_id = ?`,
      [bill_id]
    );
    if (Number(itemCountRow?.cnt || 0) > 0) {
      conn.release();
      return res.status(400).json({ success: false, message: "Only direct bills (without itemized treatments/medications) can be edited" });
    }

    const currentPaid = Number(bill.paid_amount || 0);
    if (finalAmount < currentPaid) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: `New net amount (₹${finalAmount}) cannot be less than already paid amount (₹${currentPaid})`,
      });
    }

    await conn.beginTransaction();

    const oldNet = Number(bill.amount || bill.total_amount || 0);
    const commissionPercent = Number(bill.commission_percent || 0);
    const superAdminShare = Number(((finalAmount * commissionPercent) / 100).toFixed(2));
    const clinicShare = Number((finalAmount - superAdminShare).toFixed(2));

    let newStatus = "unpaid";
    if (currentPaid >= finalAmount) {
      newStatus = "paid";
    } else if (currentPaid > 0) {
      newStatus = "partially_paid";
    }

    const auditNote =
      oldNet !== finalAmount
        ? `Updated by Super Admin: ₹${oldNet} to ₹${finalAmount}`
        : `Updated by Super Admin`;
    const rawBaseNote = notes !== undefined ? String(notes).trim() : (bill.notes ? String(bill.notes).trim() : "");
    // Strip previous auto-appended audit messages so repeated edits don't duplicate or overflow VARCHAR(255)
    const cleanBaseNote = rawBaseNote
      .replace(/(?:^|\s*\|\s*)(?:\[Edited by Super Admin:[^\]]*\]|Updated by Super Admin(?::[^|]*)?|Amount updated:[^|]*|Bill amount updated[^|]*|Bill details updated[^|]*|Bill updated)\s*/gi, "")
      .trim();
    const combinedNotes = cleanBaseNote ? `${cleanBaseNote} | ${auditNote}` : auditNote;
    const updatedNotes = combinedNotes.length > 255 ? combinedNotes.slice(0, 255) : combinedNotes;

    await conn.query(
      `UPDATE bills
       SET total_amount = ?,
           amount = ?,
           discount = ?,
           discount_type = ?,
           super_admin_share = ?,
           clinic_share = ?,
           status = ?,
           notes = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        rawAmount,
        finalAmount,
        discType ? discVal : 0,
        discType,
        superAdminShare,
        clinicShare,
        newStatus,
        updatedNotes,
        bill_id,
      ]
    );

    await conn.commit();

    const [[updatedBill]] = await conn.query(
      `SELECT id, user_id, bill_id, clinic_id, appointment_id, linked_appointment_ids, total_amount, amount,
              discount, discount_type, paid_amount,
              GREATEST(0, (COALESCE(amount, total_amount) - paid_amount)) AS due_amount,
              status, created_at, item_type, notes
       FROM bills WHERE id = ?`,
      [bill_id]
    );

    conn.release();
    return res.json({
      success: true,
      message: `Bill updated successfully. New net amount is ₹${finalAmount.toLocaleString()}.`,
      bill: updatedBill,
    });
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (_) {}
      conn.release();
    }
    console.error("editDirectBill error:", error);
    return res.status(500).json({ success: false, message: error.message || "Failed to edit bill" });
  }
};

/**
 * Super Admin: Delete an unpaid direct bill
 */
const deleteDirectBill = async (req, res) => {
  const currentUser = req.user;
  if (!currentUser || Number(currentUser.role_id) !== 1) {
    return res.status(403).json({ success: false, message: "Only Super Admin can delete bills" });
  }

  const { bill_id } = req.body;
  if (!bill_id) {
    return res.status(400).json({ success: false, message: "bill_id is required" });
  }

  const conn = await db.getConnection();
  try {
    const [[bill]] = await conn.query(`SELECT * FROM bills WHERE id = ?`, [bill_id]);
    if (!bill) {
      conn.release();
      return res.status(404).json({ success: false, message: "Bill not found" });
    }

    if (Number(bill.paid_amount || 0) > 0 || String(bill.status || "").toLowerCase() !== "unpaid") {
      conn.release();
      return res.status(400).json({ success: false, message: "Only unpaid direct bills can be deleted" });
    }

    const [[itemCountRow]] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM bill_items WHERE bill_id = ?`,
      [bill_id]
    );
    if (Number(itemCountRow?.cnt || 0) > 0) {
      conn.release();
      return res.status(400).json({ success: false, message: "Only direct bills (without itemized treatments/medications) can be deleted" });
    }

    const [[paidPaymentRow]] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM bill_item_payments WHERE bill_id = ? AND LOWER(status) IN ('captured', 'paid')`,
      [bill_id]
    );
    const [[cfSuccessRow]] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM clinic_payments_cashfree WHERE bill_id = ? AND UPPER(status) = 'SUCCESS'`,
      [bill_id]
    );
    if (Number(paidPaymentRow?.cnt || 0) > 0 || Number(cfSuccessRow?.cnt || 0) > 0) {
      conn.release();
      return res.status(400).json({ success: false, message: "Cannot delete a bill with completed payment records" });
    }

    await conn.beginTransaction();
    await conn.query(`DELETE FROM bill_item_payments WHERE bill_id = ?`, [bill_id]);
    await conn.query(`DELETE FROM clinic_payments_cashfree WHERE bill_id = ?`, [bill_id]);
    await conn.query(`DELETE FROM bills WHERE id = ?`, [bill_id]);
    await conn.commit();

    conn.release();
    return res.json({
      success: true,
      message: `Bill ${bill.bill_id || bill_id} deleted successfully.`,
    });
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (_) {}
      conn.release();
    }
    console.error("deleteDirectBill error:", error);
    return res.status(500).json({ success: false, message: error.message || "Failed to delete bill" });
  }
};

module.exports = {
  createBill,
  getBills,
  getBillItemsByBillId,
  getclinicsinbillsforpatinet,
  getBillPayments,
  getAllBills,
  getallBillPayments,
  generateInvoice,
  addAmountToBill,
  editDirectBill,
  deleteDirectBill
};
