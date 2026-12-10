const db = require('../../db');

const addOrUpdateChiefComplaint1 = async (req, res,next) => {
  const { id, chief_name } = req.body;

  if (!chief_name) {
    return res.status(400).json({ success: false, message: "Chief name is required." });
  }

  try {
    if (id) { 
      const [result] = await db.query(
        'UPDATE chief_complaints SET chief_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [chief_name, id]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Chief complaint not found." });
      }

      res.json({
        success: true,
        message: "Chief complaint updated successfully."
      });
    } else { 
      await db.query(
        'INSERT INTO chief_complaints (chief_name) VALUES (?)',
        [chief_name]
      );

      res.status(201).json({
        success: true,
        message: "Chief complaint added successfully."
      });
    }
  } catch (error) {
    console.error("Error adding or updating chief complaint:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const addOrUpdateChiefComplaint = async (req, res,next) => {
  const currentUser=req.user;
   const { id, chief_name} = req.body;
   const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    const connection = await db.getConnection();
  try {
    if(clinic_id){
      if(id){
        let updateclinicquery = `UPDATE clinic_chief_complaints SET updated_by=1, `
        let updateclinicparams = [];
        if(chief_name){
         updateclinicquery+=`chief_name=?, `;
         updateclinicparams.push(chief_name);
        }
        if(updateclinicparams.length ===0){
           return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updateclinicquery+=`updated_at= NOW() WHERE id=? `;
         updateclinicparams.push(id);
         await connection.query(updateclinicquery,updateclinicparams);

         const [[getchief]]= await connection.query(`SELECT chief_name FROM clinic_chief_complaints WHERE id=?`,[id]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
         VALUES (?,?,?,?,?,?)`,[id,'clinic','chief_complaints','update',req.user.id,getchief.chief_name]);
         
         return res.status(200).json({success:true,message:"chief_complaint Updated"});
      }
      else{
        let created_by=1;
        let [clinicInsertQuery] = await connection.query(`INSERT INTO clinic_chief_complaints(clinic_id,chief_name,created_by) VALUES(?,?,?)`,[clinic_id,chief_name,created_by]);

        await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,name,updated_type,user_id)
          VALUES (?,?,?,?,?,?)`,[clinicInsertQuery.insertId,'clinic','chief_complaints',chief_name,'new',req.user.id]);

         return res.status(200).json({success:true,message:"chief_complaint Added Successfully"});
      }
    }
    else{
      if(id){
        if(!chief_name){
           return res.status(400).json({success:false,message:"Medication_name required"});
        }
        await connection.query(`UPDATE chief_complaints SET chief_name = ? WHERE id=?`,[chief_name,id]);

        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[id,'super_admin','chief_complaints','update',req.user.id,chief_name]);
        
        await connection.query(`UPDATE clinic_chief_complaints SET chief_name = ? WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[chief_name,id]);
        const [ids] = await connection.query(`SELECT id FROM clinic_chief_complaints  WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[id])
         res.status(200).json({success:true,message:"chief_complaint Updated"});
         (async()=>{
          try{
           if(ids.length>0){
             
            for(const item of ids){
              await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[item.id,'clinic','chief_complaints','update',req.user.id,chief_name]);
            }
           }
          }catch (err) {
        console.error("Background task error:", err);
      }
         })();
      }
      else{
        const [getid] = await connection.query(`INSERT INTO chief_complaints(chief_name) VALUES(?)`,[chief_name]);

        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[getid.insertId,'super_admin','chief_complaints','new',req.user.id,chief_name]);

        const [getclinicIds] =await connection.query(`SELECT id FROM clinics WHERE delete_status=0`,[]);
        if(getclinicIds.length===0){
          return res.status(200).json({success:true,message:"Medication Added"});
        }
        
       res.status(200).json({success:true,message:"chief_complaint Added"});
      (async()=>{
             try{
                  for (const clinic of getclinicIds) {
         const [newid] =  await connection.query(`INSERT INTO clinic_chief_complaints(main_catalog_id,clinic_id,chief_name) VALUES(?,?,?)`,[getid.insertId,clinic.id,chief_name]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[newid.insertId,'clinic','chief_complaints','new',req.user.id,chief_name]);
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

const getAllChiefComplaints1 = async (req, res,next) => {
  try {
    const [rows] = await db.query('SELECT * FROM chief_complaints WHERE delete_status=0');
    
    res.json({
      success: true,
      message: "All chief complaints fetched successfully.",
      data: rows
    });
  } catch (error) {
    console.error("Error fetching all chief complaints:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const getAllChiefComplaints = async (req,res,next)=>{
  const currentUser = req.user;
  console.log(req.user);
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_chief_complaints 
                                   WHERE clinic_id=? AND delete_status=0
                                   ORDER BY  status ASC,chief_name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM chief_complaints WHERE delete_status=0
                                    ORDER BY chief_name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting chief_complaints:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getAllChiefComplaintszero = async (req,res,next)=>{
  const currentUser = req.user;
  console.log(req.user);
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_chief_complaints 
                                    WHERE clinic_id=? AND delete_status=0 AND status=0
                                    ORDER BY  chief_name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM chief_complaints WHERE delete_status=0 ORDER BY chief_name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting chief_complaints:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}

const getChiefComplaintById = async (req, res,next) => {
  const { id } = req.params;

  try {
    const [rows] = await db.query('SELECT * FROM chief_complaints WHERE id = ? AND delete_status=0', [id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Chief complaint not found." });
    }

    res.json({
      success: true,
      message: "Chief complaint fetched successfully.",
      data: rows[0]
    });
  } catch (error) {
    console.error("Error fetching chief complaint by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};



const deleteAllChiefComplaints = async (req, res,next) => {
  try {
    const [result] = await db.query('UPDATE chief_complaints SET delete_status=1 WHERE id>0');

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "No chief complaints to delete." });
    }

    res.json({
      success: true,
      message: "All chief complaints deleted successfully."
    });
  } catch (error) {
    console.error("Error deleting all chief complaints:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};


const deleteChiefComplaintById = async (req, res,next) => { 
  const { id } = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  try {
    if(clinic_id){
       await  db.query(`UPDATE clinic_chief_complaints SET delete_status=1 WHERE id=?`,[id]);
    }
    else{
    const [result] = await db.query('UPDATE chief_complaints SET delete_status=1 WHERE id = ?', [id]);
    await db.query('UPDATE clinic_chief_complaints SET delete_status=1  WHERE main_catalog_id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status().json({ success: false, message: "Chief complaint not found." });
    }
  }

    res.json({
      success: true,
      message: "Chief complaint deleted successfully."
    });
  } catch (error) {
    console.error("Error deleting chief complaint by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const updateviewstatus = async (req, res,next) => { 
  const {id,type,status} = req.body;
  if(!id || !type ){
    return res.status(400).json({success:true,message:"type and id are required"});
  }
  if(status  === null || status === undefined){
    return res.status(400).json({success:true,message:"status is required"});
  }

  try{
    let query = `UPDATE `;
    params=[];
    if(type==="chief_complaints"){
      query+=`clinic_chief_complaints `;
    }
    else if(type==="diagnosis_type"){
      query+=`clinic_diagnosis_type `;
    }else if(type==="medications"){
      query+=`clinic_medications `;
    }
    else if(type==="medicalhistory"){
      query+=` clinic_medical_history_options  `;
    }
    else if(type==="treatment_types"){
      query+=`clinic_treatment_types `;
    }
    else{
return res.status(400).json({ success: false, message: "Invalid type" });  
  }

  query+=` SET status=? WHERE id=?`
  params.push(status,id);
  await db.query(query,params);

return res.status(200).json({ success: true, message: "Status updated successfully" });  


  }catch (error) {
    console.error("Error updating view_status", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
// const updateviewstatus = async (req, res,next) => { 
//   const {id,type,status=0} = req.body;
//   const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
//   if(!id || !type ){
//     return res.status(400).json({success:true,message:"type and id are required"});
//   }
//   try{

//     if(clinic_id){
//     let query = `UPDATE `;
//     params=[];
//     if(type==="chief_complaints"){
//       query+=`clinic_chief_complaints `;
//     }
//     else if(type==="diagnosis_type"){
//       query+=`clinic_diagnosis_type `;
//     }else if(type==="medications"){
//       query+=`clinic_medications `;
//     }
//     else if(type==="treatment_types"){
//       query+=`clinic_treatment_types `;
//     }
//     else{
// return res.status(400).json({ success: false, message: "Invalid type" });  
//   }

//   query+=` SET status=? WHERE id=?`
//   params.push(status,id);
//   await db.query(query,params);
// }
//   else{
//     params=[];
//     if(type==="chief_complaints"){
//       await db.query(`UPDATE clinic_chief_complaints SET status = ? WHERE main_catalog_id=?`,[status,id]);
//       await db.query(`UPDATE chief_complaints SET status = ? WHERE id=?`,[status,id]);
//     }
//     else if(type==="diagnosis_type"){
//       await db.query(`UPDATE clinic_diagnosis_type SET status = ? WHERE main_catalog_id=?`,[status,id]);
//       await db.query(`UPDATE diagnosis_type SET status = ? WHERE id=?`,[status,id]);
//     }else if(type==="medications"){
//       await db.query(`UPDATE clinic_medications SET status = ? WHERE main_catalog_id=?`,[status,id]);
//       await db.query(`UPDATE medications SET status = ? WHERE id=?`,[status,id]);
//     }
//     else if(type==="treatment_types"){
//       await db.query(`UPDATE clinic_treatment_types SET status = ? WHERE main_catalog_id=?`,[status,id]);
//       await db.query(`UPDATE treatment_types SET status = ? WHERE id=?`,[status,id]);
//     }
//     else{
// return res.status(400).json({ success: false, message: "Invalid type" });  
//   }
// }

// return res.status(200).json({ success: true, message: "Status updated successfully" });  


//   }catch (error) {
//     console.error("Error updating view_status", error);
  // // return res.status(500).json({ success: false, message: "Server error." });
  // next(error);
//   }
// };
module.exports = {addOrUpdateChiefComplaint,
   getAllChiefComplaints,
    getChiefComplaintById,
     deleteChiefComplaintById, 
     deleteAllChiefComplaints,
    updateviewstatus,
  getAllChiefComplaintszero
 }

