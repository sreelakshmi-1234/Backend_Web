const db = require('../../db');

const addOrUpdateDiagnosisType1 = async (req, res,next) => {
  const { id, diagnosis_name } = req.body;
  const userId = req.user?.id;  

  if (!diagnosis_name) {
    return res.status(400).json({ success: false, message: "Diagnosis name is required." });
  }

  if (!userId) {
    return res.status(401).json({ success: false, message: "User not authenticated." });
  }

  try {
    if (id) { 
      const [result] = await db.query(
        'UPDATE diagnosis_type SET diagnosis_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?',
        [diagnosis_name, id, userId]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Diagnosis type not found or not authorized." });
      }

      res.json({
        success: true,
        message: "Diagnosis type updated successfully."
      });
    } else { 
      await db.query(
        'INSERT INTO diagnosis_type (diagnosis_name, user_id) VALUES (?, ?)',
        [diagnosis_name, userId]
      );

      res.status(201).json({
        success: true,
        message: "Diagnosis type added successfully."
      });
    }
  } catch (error) {
    console.error("Error adding or updating diagnosis type:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const addOrUpdateDiagnosisType = async (req, res,next) => {
  const currentUser=req.user;
   const { id, diagnosis_name} = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    const connection = await db.getConnection();
  try {
    if(clinic_id){
      if(id){
        let updateclinicquery = `UPDATE clinic_diagnosis_type SET updated_by=1,`
        let updateclinicparams = [];
        if(diagnosis_name){
         updateclinicquery+=`diagnosis_name=?, `;
         updateclinicparams.push(diagnosis_name);
        }
        if(updateclinicparams.length ===0){
           return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updateclinicquery+=`updated_at= NOW() WHERE id=? `;
         updateclinicparams.push(id);
         await connection.query(updateclinicquery,updateclinicparams);
         
        const [[getdiag]]= await connection.query(`SELECT diagnosis_name FROM clinic_diagnosis_type WHERE id=?`,[id]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
        VALUES (?,?,?,?,?,?)`,[id,'clinic','diagnosis_types','update',req.user.id,getdiag.diagnosis_name]);
                  
         return res.status(200).json({success:true,message:"diagnosis_name Updated"});
      }
      else{
        let created_by=1;
        let [clinicInsertQuery] = await connection.query(`INSERT INTO clinic_diagnosis_type(clinic_id,diagnosis_name,created_by) VALUES(?,?,?)`,[clinic_id,diagnosis_name,created_by]);
        
        await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,name,updated_type,user_id)
          VALUES (?,?,?,?,?,?)`,[clinicInsertQuery.insertId,'clinic','diagnosis_types',diagnosis_name,'new',req.user.id]);

         return res.status(200).json({success:true,message:"diagnosis_type Added Successfully"});
      }
    }
    else{
      if(id){
        if(!diagnosis_name){
           return res.status(400).json({success:false,message:"diagnosis_name required"});
        }
        await connection.query(`UPDATE diagnosis_type SET diagnosis_name = ? WHERE id=?`,[diagnosis_name,id]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[id,'super_admin','diagnosis_types','update',req.user.id,diagnosis_name]);
        
        await connection.query(`UPDATE clinic_diagnosis_type SET diagnosis_name = ? WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[diagnosis_name,id]);
        const [ids] = await connection.query(`SELECT id FROM clinic_diagnosis_type WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[id])
         res.status(200).json({success:true,message:"chief_complaint Updated"});
         (async() =>{
            try{
                if(ids.length>0){
             
            for(const item of ids){
              await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[item.id,'clinic','diagnosis_types','update',req.user.id,diagnosis_name]);
            }
           }
            }catch (err) {
        console.error("Background task error:", err);
      }
         })();
      }
      else{
        const [newdiag] = await connection.query(`INSERT INTO diagnosis_type(diagnosis_name) VALUES(?)`,[diagnosis_name]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[newdiag.insertId,'super_admin','diagnosis_types','update',req.user.id,diagnosis_name]);
        
        const [getclinicIds] =await connection.query(`SELECT id FROM clinics WHERE delete_status=0`,[]);
        if(getclinicIds.length===0){
          return res.status(200).json({success:true,message:"diagnosis Added"});
        }
        
       res.status(200).json({success:true,message:"diagnosis_type Added"});
       (async()=>{
        try{
         for (const clinic of getclinicIds) {
          const [diag] = await connection.query(`INSERT INTO clinic_diagnosis_type(main_catalog_id,clinic_id,diagnosis_name) VALUES(?,?,?)`,[newdiag.insertId,clinic.id,diagnosis_name]);
           await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[diag.insertIdid,'clinic','diagnosis_types','update',req.user.id,diagnosis_name]);
           
      }
        }catch (err) {
        console.error("Background task error:", err);
      }
       })();
    }

   }} catch (error) {
    console.error('Error in add Or Update chief_complaint:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }finally {
  if (connection) connection.release(); 
}
};

const getAllDiagnosisTypes1 = async (req, res,next) => {
  try {
    const [rows] = await db.query(
      'SELECT id, diagnosis_name, user_id, created_at, updated_at FROM diagnosis_type WHERE delete_status=0' 
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No diagnosis types found."
      });
    }

    res.json({
      success: true,
      message: "Diagnosis types fetched successfully.",
      data: rows
    });
  } catch (error) {
    console.error("Error fetching diagnosis types:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const getAllDiagnosisTypes = async (req,res,next)=>{
  const currentUser = req.user;
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_diagnosis_type 
                                    WHERE clinic_id=? AND delete_status=0
                                    ORDER BY  status ASC,diagnosis_name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM diagnosis_type WHERE delete_status=0 ORDER BY diagnosis_name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting diagnosis:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getAllDiagnosisTypesZero = async (req,res,next)=>{
  const currentUser = req.user;
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_diagnosis_type
                                  WHERE clinic_id=? AND delete_status=0 AND status=0
                                  ORDER BY  diagnosis_name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM diagnosis_type WHERE delete_status=0 ORDER BY diagnosis_name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting diagnosis:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getDiagnosisTypeById = async (req, res,next) => {
  const { id } = req.params;

  try {
    const [rows] = await db.query(
      'SELECT id, diagnosis_name, user_id, created_at, updated_at FROM diagnosis_type WHERE id = ?',
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Diagnosis type not found."
      });
    }

    res.json({
      success: true,
      message: "Diagnosis type fetched successfully.",
      data: rows[0]
    });
  } catch (error) {
    console.error("Error fetching diagnosis type by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};

const deleteAllDiagnosisTypes = async (req, res,next) => {
  try {
    const [result] = await db.query('UPDATE diagnosis_type SET delete_status=1 WHERE id>0');

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "No diagnosis types found to delete."
      });
    }

    res.json({
      success: true,
      message: "All diagnosis types deleted successfully."
    });
  } catch (error) {
    console.error("Error deleting all diagnosis types:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};

const deleteDiagnosisTypeById = async (req, res,next) => {
  const { id } = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  try {
    if(clinic_id){
      await db.query(`UPDATE clinic_diagnosis_type SET delete_status=1 WHERE id=?`,[id]);
    }
    const [result] = await db.query(
      'UPDATE diagnosis_type SET delete_status=1 WHERE id = ?',
      [id]
    );
    await db.query(
      'UPDATE clinic_diagnosis_type SET delete_status=1 WHERE main_catalog_id = ?',
      [id]
    );


    res.json({
      success: true,
      message: "Diagnosis type deleted successfully."
    });
  } catch (error) {
    console.error("Error deleting diagnosis type by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};

module.exports = { addOrUpdateDiagnosisType,
   getAllDiagnosisTypes,
    getDiagnosisTypeById, 
    deleteAllDiagnosisTypes
    , deleteDiagnosisTypeById,
  getAllDiagnosisTypesZero };
