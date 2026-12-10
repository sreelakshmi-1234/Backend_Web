const db = require('../../db');

const addOrUpdateTreatmentType1 = async (req, res, next) => {
  const { id, treatment_name } = req.body;
  const userId = req.user?.id;

  if (!treatment_name) {
    return res.status(400).json({ message: "Treatment name is required." });
  }

  try {
    if (id) {
      const [result] = await db.query(
        `UPDATE treatment_types SET treatment_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?`,
        [treatment_name, id, userId]
      );
      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Treatment type not found or unauthorized." });
      }
      res.json({ message: "Treatment type updated successfully." });
    } else {
      await db.query(
        `INSERT INTO treatment_types (user_id, treatment_name) VALUES (?, ?)`,
        [userId, treatment_name]
      );
      res.status(201).json({ message: "Treatment type added successfully." });
    }
  } catch (error) {
    console.error("Error adding/updating treatment type:", error);
    // res.status(500).json({ message: "Server error." });
    next(error);
  }
};
const addOrUpdateTreatmentType = async (req, res, next) => {
  const currentUser = req.user;
  const user_id = currentUser.id;
  const { id, treatment_name, price, min_price, max_price } = req.body;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  let connection;

  const effectiveMin = min_price !== undefined && min_price !== null && min_price !== "" ? Number(min_price) : (price !== undefined && price !== null && price !== "" ? Number(price) : null);
  const effectiveMax = max_price !== undefined && max_price !== null && max_price !== "" ? Number(max_price) : (price !== undefined && price !== null && price !== "" ? Number(price) : null);
  const effectivePrice = price !== undefined && price !== null && price !== "" ? Number(price) : effectiveMin;

  try {
    connection = await db.getConnection();
    if (clinic_id) {
      if (id) {
        let updateclinicquery = `UPDATE clinic_treatment_types SET updated_by=1, `
        let updateclinicparams = [];
        if (treatment_name) {
          updateclinicquery += `treatment_name=?, `;
          updateclinicparams.push(treatment_name);
        }
        if (price !== null && price !== undefined) {
          updateclinicquery += `price=?, `;
          updateclinicparams.push(price);
        }
        if (min_price !== null && min_price !== undefined) {
          updateclinicquery += `min_price=?, `;
          updateclinicparams.push(min_price);
        }
        if (max_price !== null && max_price !== undefined) {
          updateclinicquery += `max_price=?, `;
          updateclinicparams.push(max_price);
        }
        if (updateclinicparams.length === 0) {
          return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updateclinicquery += `updated_at= NOW() WHERE id=? `;
        updateclinicparams.push(id);
        await connection.query(updateclinicquery, updateclinicparams);

        const [[getmed]] = await connection.query(`SELECT treatment_name, price, min_price, max_price FROM clinic_treatment_types WHERE id=?`, [id]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`, [id, 'clinic', 'treatment_types', 'update', req.user.id, getmed.treatment_name, getmed.price]);

        return res.status(200).json({ success: true, message: "treatment_name Updated" });
      }
      else {
        let created_by = 1;
        let [clinicInsertQuery] = await connection.query(
          `INSERT INTO clinic_treatment_types(clinic_id,treatment_name,price,min_price,max_price,created_by) VALUES(?,?,?,?,?,?)`,
          [clinic_id, treatment_name, effectivePrice, effectiveMin, effectiveMax, created_by]
        );
        await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,name,price,updated_type,user_id)
          VALUES (?,?,?,?,?,?,?)`, [clinicInsertQuery.insertId, 'clinic', 'treatment_types', treatment_name, effectivePrice, 'new', req.user.id]);
        return res.status(200).json({ success: true, message: "treatment_type Added Successfully" });
      }
    }
    else {
      if (id) {
        let updatequery = `UPDATE treatment_types SET `
        let updateparams = [];
        let catalog_update = `UPDATE clinic_treatment_types SET `
        let clinicupdateparams = [];
        if (treatment_name) {
          updatequery += `treatment_name=?, `;
          updateparams.push(treatment_name);
          catalog_update += `treatment_name=?, `;
          clinicupdateparams.push(treatment_name);
        }
        if (price !== null && price !== undefined) {
          updatequery += `price=?, `;
          updateparams.push(price);
          catalog_update += `price=?, `;
          clinicupdateparams.push(price);
        }
        if (min_price !== null && min_price !== undefined) {
          updatequery += `min_price=?, `;
          updateparams.push(min_price);
          catalog_update += `min_price=?, `;
          clinicupdateparams.push(min_price);
        }
        if (max_price !== null && max_price !== undefined) {
          updatequery += `max_price=?, `;
          updateparams.push(max_price);
          catalog_update += `max_price=?, `;
          clinicupdateparams.push(max_price);
        }
        if (updateparams.length === 0) {
          return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updatequery += `updated_at= NOW() WHERE id=? `;
        updateparams.push(id);
        await db.query(updatequery, updateparams);
        const [[getmed]] = await connection.query(`SELECT treatment_name, price, min_price, max_price FROM treatment_types WHERE id=?`, [id]);

        await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`, [id, 'super_admin', 'treatment_types', 'new', req.user.id, getmed.treatment_name, getmed.price]);

        catalog_update += `updated_at= NOW() WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`;
        clinicupdateparams.push(id);
        await connection.query(catalog_update, clinicupdateparams);
        const [getids] = await connection.query(`SELECT id FROM clinic_treatment_types WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,
          [id]
        )

        res.status(200).json({ success: true, message: "Treatment Updated" });
        (async () => {
          try {
            if (getids.length > 0) {
              for (const item of getids) {
                const [[getitem]] = await db.query(`SELECT id,treatment_name,price FROM clinic_treatment_types WHERE id=?`, [item.id]);
                await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`, [item.id, 'clinic', 'treatment_types', 'update', req.user.id, getitem.treatment_name, getitem.price]);
              }
            }
          } catch (err) {
            console.error("Background task error:", err);
          }
        })();
      }
      else {
        const [getid] = await db.query(`INSERT INTO treatment_types(treatment_name,price,min_price,max_price) VALUES(?,?,?,?)`, [treatment_name, effectivePrice, effectiveMin, effectiveMax]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`, [getid.insertId, 'super_admin', 'treatment_types', 'new', req.user.id, treatment_name, effectivePrice]);
        const [getclinicIds] = await db.query(`SELECT id FROM clinics WHERE delete_status=0`, []);
        if (getclinicIds.length === 0) {
          return res.status(200).json({ success: true, message: "Treatment Added" });
        }

        res.status(200).json({ success: true, message: "Treatment Added" });
        (async () => {
          try {
            for (const clinic of getclinicIds) {
              const [insert] = await db.query(`INSERT INTO clinic_treatment_types(main_catalog_id,clinic_id,treatment_name,price,min_price,max_price) VALUES(?,?,?,?,?,?)`, [getid.insertId, clinic.id, treatment_name, effectivePrice, effectiveMin, effectiveMax]);
              await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`, [insert.insertId, 'clinic', 'treatment_types', 'new', req.user.id, treatment_name, effectivePrice]);
            }
          } catch (err) {
            console.error("Background task error:", err);
          }
        })();
      }

    }
  } catch (error) {
    console.error('Error in add Or Update treatment_type:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
const getTreatmentTypes = async (req, res, next) => {
  const userId = req.user?.id;

  try {
    const [rows] = await db.query(
      `SELECT 
         tt.id as treatment_id,
         tt.treatment_name,
         tt.created_at as treatment_created_at,
         tt.updated_at as treatment_updated_at,
         u.id as user_id,
         u.role_id,
         u.full_name,
         u.phone_number,
         u.email,
         u.phone_country_code,
         u.gender,
         u.dob,
         u.alternate_phone_number,
         u.alternate_phone_number_country_code,
         u.relation,
         u.medical_history,
         u.profile,
         u.occupation,
         u.origin_country,
         u.country,
         u.state,
         u.address,
         u.status,
         u.created_at as user_created_at,
         u.updated_at as user_updated_at
       FROM treatment_types tt
       JOIN users u ON tt.user_id = u.id
       WHERE tt.user_id = ?`,
      [userId]
    );

    const formatted = rows.map(row => ({
      id: row.treatment_id,
      treatment_name: row.treatment_name,
      created_at: row.treatment_created_at,
      updated_at: row.treatment_updated_at,
      user: {
        id: row.user_id,
        role_id: row.role_id,
        full_name: row.full_name,
        phone_number: row.phone_number,
        email: row.email,
        phone_country_code: row.phone_country_code,
        gender: row.gender,
        dob: row.dob,
        alternate_phone_number: row.alternate_phone_number,
        alternate_phone_number_country_code: row.alternate_phone_number_country_code,
        relation: row.relation,
        medical_history: row.medical_history,
        profile: row.profile,
        occupation: row.occupation,
        origin_country: row.origin_country,
        country: row.country,
        state: row.state,
        address: row.address,
        status: row.status,
        created_at: row.user_created_at,
        updated_at: row.user_updated_at
      }
    }));

    res.json({
      success: true,
      message: "Treatment types fetched successfully.",
      data: formatted
    });

  } catch (error) {
    console.error("Error fetching treatment types:", error);
    // res.status(500).json({
    //   success: false,
    //   message: "Server error."
    // });
    next(error);
  }
};
const getAllTreatmentTypes1 = async (req, res, next) => {
  try {
    const [TreatmentTypes] = await db.query(`SELECT * FROM treatment_types WHERE delete_status=0`, []);
    if (TreatmentTypes.length === 0) {
      return res.status(200).json({
        success: true,
        message: "no records in TreatmentTypes"
      })
    }
    else {
      return res.status(200).json({
        success: true,
        TreatmentTypes: TreatmentTypes
      })
    }
  }
  catch (error) {
    console.error('Error in addUserMedicalHistory:', error);
    // return res.status(500).json({ message: 'Internal server error.' });
    next(error);
  }
}
const getAllTreatmentTypes = async (req, res, next) => {
  const currentUser = req.user;
  try {
    let getmeds = [];
    const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;

    if (clinic_id) {
      [getmeds] = await db.query(`SELECT * FROM clinic_treatment_types
                                    WHERE clinic_id=? AND delete_status=0
                                    ORDER BY  status ASC,treatment_name ASC`, [clinic_id]);
    }
    else {
      [getmeds] = await db.query(`SELECT * FROM treatment_types WHERE delete_status=0 ORDER BY treatment_name ASC`, []);
    }
    return res.status(200).json({ success: true, data: getmeds });
  }
  catch (error) {
    console.error('Error getting treatment_types:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getAllTreatmentTypesZero = async (req, res, next) => {
  const currentUser = req.user;
  try {
    let getmeds = [];
    let clinic_id = req.body?.clinic_id ?? req.body?.branch_id ?? req.user?.branch_id ?? null;

    if (!clinic_id && req.body?.appointment_id) {
      const [[apt]] = await db.query(
        `SELECT branch_id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [req.body.appointment_id, req.body.appointment_id]
      );
      if (apt?.branch_id) {
        clinic_id = apt.branch_id;
      }
    }

    if (clinic_id) {
      [getmeds] = await db.query(`SELECT * FROM clinic_treatment_types 
                                WHERE clinic_id=? AND delete_status=0 AND status=0
                                ORDER BY status ASC, treatment_name ASC`, [clinic_id]);
    }
    
    if (!getmeds || getmeds.length === 0) {
      [getmeds] = await db.query(`SELECT * FROM treatment_types WHERE delete_status=0 ORDER BY treatment_name ASC`, []);
    }
    return res.status(200).json({ success: true, data: getmeds });
  }
  catch (error) {
    console.error('Error getting treatment_types:', error);
    next(error);
  }
}



const getTreatmentTypeById = async (req, res, next) => {
  const { id } = req.params;

  try {
    const [rows] = await db.query(
      `SELECT 
         tt.id as treatment_id,
         tt.treatment_name,
         tt.created_at as treatment_created_at,
         tt.updated_at as treatment_updated_at,
         u.id as user_id,
         u.role_id,
         u.full_name,
         u.phone_number,
         u.email,
         u.phone_country_code,
         u.gender,
         u.dob,
         u.alternate_phone_number,
         u.alternate_phone_number_country_code,
         u.relation,
         u.medical_history,
         u.profile,
         u.occupation,
         u.origin_country,
         u.country,
         u.state,
         u.address,
         u.status,
         u.created_at as user_created_at,
         u.updated_at as user_updated_at
       FROM treatment_types tt
       JOIN users u ON tt.user_id = u.id
       WHERE tt.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Treatment type not found."
      });
    }

    const row = rows[0];

    res.json({
      success: true,
      message: "Treatment type fetched successfully.",
      data: {
        id: row.treatment_id,
        treatment_name: row.treatment_name,
        created_at: row.treatment_created_at,
        updated_at: row.treatment_updated_at,
        user: {
          id: row.user_id,
          role_id: row.role_id,
          full_name: row.full_name,
          phone_number: row.phone_number,
          email: row.email,
          phone_country_code: row.phone_country_code,
          gender: row.gender,
          dob: row.dob,
          alternate_phone_number: row.alternate_phone_number,
          alternate_phone_number_country_code: row.alternate_phone_number_country_code,
          relation: row.relation,
          medical_history: row.medical_history,
          profile: row.profile,
          occupation: row.occupation,
          origin_country: row.origin_country,
          country: row.country,
          state: row.state,
          address: row.address,
          status: row.status,
          created_at: row.user_created_at,
          updated_at: row.user_updated_at
        }
      }
    });

  } catch (error) {
    console.error("Error fetching treatment type:", error);
    // res.status(500).json({
    //   success: false,
    //   message: "Server error."
    // });
    next(error);
  }
};

const deleteTreatmentTypeById = async (req, res, next) => {
  const { id } = req.body;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;

  try {
    if (clinic_id) {
      await db.query(`UPDATE clinic_treatment_types SET delete_status=1 WHERE id=?`, [id]);
    }
    else {
      const [result] = await db.query(`UPDATE treatment_types SET delete_status=1 WHERE id = ?`, [id]);
      await db.query(`UPDATE clinic_treatment_types SET delete_status=1 WHERE main_catalog_id = ?`, [id]);
    }

    res.json({
      success: true,
      message: "Treatment type deleted successfully."
    });

  } catch (error) {
    console.error("Error deleting treatment type:", error);
    // res.status(500).json({
    //   success: false,
    //   message: "Server error."
    // });
    next(error);
  }
};


module.exports = {
  addOrUpdateTreatmentType,
  getTreatmentTypes,
  getAllTreatmentTypes,
  getTreatmentTypeById,
  deleteTreatmentTypeById,
  getAllTreatmentTypesZero
};
