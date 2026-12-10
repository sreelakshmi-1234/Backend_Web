const db = require('../db'); // adjust path if needed


const getUsersByIds = async (userIds) => {
  if (!userIds.length) return [];
  //const connection = await db.getConnection();
  try {
    const [rows] = await db.query(
      `SELECT id, role_id, full_name, email, dob, gender, phone_number,phone_country_code, relation,
                alternate_phone_number, alternate_phone_number_country_code, occupation,
                origin_country, country, state, address,permenant_address, profile,bio, status,delete_status,is_nri,blood_group,
                created_at, updated_at,
                CASE
                  WHEN dob REGEXP '^[0-1]{0,1}[0-9]/[0-9]{4}$' THEN
                    TIMESTAMPDIFF(
                        YEAR,
                        STR_TO_DATE(CONCAT('01/', dob), '%d/%m/%Y'),
                        CURDATE()
                      ) - 
                      (DATE_FORMAT(CURDATE(), '%m') < DATE_FORMAT(STR_TO_DATE(CONCAT('01/', dob), '%d/%m/%Y'), '%m'))
                  WHEN dob REGEXP '^[0-9]+$' THEN
                    CAST(dob AS SIGNED)
                  ELSE NULL
                END AS age
       FROM users
       WHERE id IN (?)`,
      [userIds]
    );
    return rows;
  } catch (err) {
    console.error('Error fetching user:', err);
    throw err;
  }
};





const getDoctor = async ({ doctor_id, branch_id, clinic_id }) => {
  //const connection = await db.getConnection();
  try {
    const whereConditions = [];
    const params = [];

    if (doctor_id) {
      if (!doctor_id || doctor_id.length === 0) return [];
      whereConditions.push('d.id IN (?)');
      params.push(doctor_id);
    }

    if (branch_id) {
      whereConditions.push('d.branch_id = ?');
      params.push(branch_id);
    }

    if (clinic_id) {
      whereConditions.push('c.clinic_id = ?');
      params.push(clinic_id);
    }

    // Ensure at least one filter is provided
    if (whereConditions.length === 0) {
      return []; // or throw an error
    }

    const whereClause = whereConditions.join(' AND ');

    const [rows] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.branch_id,
        d.designation,
        d.reg_no,
        d.bio,
        u.id AS user_id,
        u.full_name,
        u.email,
        u.profile,
        u.phone_number,
        u.phone_country_code,
        u.role_id,
        u.dob,
        u.gender,
        u.alternate_phone_number,
        u.alternate_phone_number_country_code,
        u.occupation,
        u.origin_country,
        u.country,
        u.state,
        u.address,
        u.profile,
        u.status,
        u.created_at,
        u.updated_at,
        c.clinic_id,
        c.clinic_name
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      JOIN clinics c ON d.branch_id = c.id
      WHERE ${whereClause}
      `,
      params
    );

    return rows;
  } catch (err) {
    console.error('Error fetching doctor:', err);
    throw err;
  }
};




const getClinics = async ({ clinic_id, branch_id, user_id,id} = {}) => {
  //const connection = await db.getConnection();

  try {
    let query = `SELECT * FROM clinics WHERE delete_status=0 `;
    const params = [];

    if (clinic_id) {
      query += ` AND clinic_id = ?`;
      params.push(clinic_id);
    }

    if (branch_id) {
      query += ` AND branch_id = ?`;
      params.push(branch_id);
    }

    if (user_id) {
      query += ` AND user_id = ?`;
      params.push(user_id);
    }
    if (id) {
      if (!id || id.length === 0) return [];
      query += ` AND id IN (?)`;
      params.push(id);
    }

    const [clinics] = await db.query(query, params);

    // Fetch images for each clinic
    for (let clinic of clinics) {
      const [images] = await db.query(
        `SELECT id, clinic_images FROM clinic_images WHERE clinic_id = ? AND status = 0`,
        [clinic.id]
      );
      clinic.images = images;
    }

    return clinics;
  } catch (err) {
    console.error('Error fetching clinic(s):', err);
    throw err;
  }
};





module.exports = { getUsersByIds,getDoctor,getClinics };
