const db = require('../db');
const { razorpayX } = require('../services/razorpayClient');
const { ensureClinicPayoutSetup } = require('../services/clinicPayoutService');

async function runSettlementsBatch(limit = 20) {
  // pick pending
  const settlements = await db.query("SELECT * FROM settlements WHERE status='pending' ORDER BY id ASC LIMIT ?", [limit]);

  for (const s of settlements) {
    // try to lock for us
    const res = await db.query("UPDATE settlements SET status='processing' WHERE id=? AND status='pending'", [s.id]);
    if (res.affectedRows === 0) continue; // someone else picked it

    try {
      // fetch clinic row
      const [clinicRow] = await db.query("SELECT * FROM clinic_accounts WHERE clinic_id = ?", [s.clinic_id]);
      if (!clinicRow) throw new Error('clinic row not found');

      // ensure fund account exists
      const { fundAccountId } = await (async () => {
        const setup = await ensureClinicPayoutSetup(clinicRow.clinic_id);
        return { fundAccountId: setup.fundAccountId || setup.fundAccountId };
      })();

      const amountPaise = Math.round(Number(s.amount) * 100); // rupees -> paise

      // create payout
      const payoutBody = {
        account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
        fund_account_id: clinicRow.x_fund_account_id,
        amount: amountPaise,
        currency: 'INR',
        mode: 'IMPS',
        purpose: 'payout',
        queue_if_low_balance: true,
        reference_id: `settle_${s.id}`,
        narration: `Clinic share payout - ${clinicRow.name?.slice(0,20)}`
      };

      const payoutRes = await razorpayX.post('/payouts', payoutBody);
      const data = payoutRes.data;

      // map status
      let newStatus = 'processing';
      if (data.status === 'processed') newStatus = 'paid';
      else if (data.status === 'queued' || data.status === 'processing') newStatus = 'processing';
      else newStatus = 'failed';

      await db.query(
        `UPDATE settlements
           SET rp_payout_id=?, rp_payout_status=?, rp_utr=?, status=?
         WHERE id=?`,
        [data.id, data.status, data.utr || null, newStatus, s.id]
      );

      console.log('Settlement payout created', s.id, data.id);
    } catch (err) {
      console.error('Settlement job error for id', s.id, err?.response?.data || err.message);
      await db.query("UPDATE settlements SET status='failed' WHERE id=?", [s.id]);
    }
  }
}

if (require.main === module) {
  // run directly: node jobs/runSettlements.js
  runSettlementsBatch(50).then(() => {
    console.log('Done batch');
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runSettlementsBatch };
