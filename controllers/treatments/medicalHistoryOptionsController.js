const db = require('../../db');

const addOrUpdateMedicalHistoryOption = async (req, res,next) => {
  const currentUser=req.user;
   const { id, name} = req.body;
   const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    const connection = await db.getConnection();
  try {
    if(clinic_id){
      if(id){
        let updateclinicquery = `UPDATE clinic_medical_history_options SET updated_by=1,`
        let updateclinicparams = [];
        if(name){
         updateclinicquery+=`name=?, `;
         updateclinicparams.push(name);
        }
        if(updateclinicparams.length ===0){
           return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updateclinicquery+=`updated_at= NOW() WHERE id=? `;
         updateclinicparams.push(id);
         await connection.query(updateclinicquery,updateclinicparams);

         const [[getchief]]= await connection.query(`SELECT name FROM clinic_medical_history_options WHERE id=?`,[id]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
         VALUES (?,?,?,?,?,?)`,[id,'clinic','medical_history','update',req.user.id,getchief.name]);
         
         return res.status(200).json({success:true,message:"clinic_medical_history_option Updated"});
      }
      else{
        let created_by=1;
        let [clinicInsertQuery] = await connection.query(`INSERT INTO clinic_medical_history_options(clinic_id,name,created_by) VALUES(?,?,?)`,[clinic_id,name,created_by]);
         await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,name,updated_type,user_id)
          VALUES (?,?,?,?,?,?)`,[clinicInsertQuery.insertId,'clinic','medical_history',name,'new',req.user.id]);

         return res.status(200).json({success:true,message:"clinic_medical_history_option Added Successfully"});
      }
    }
    else{
      if(id){
        if(!name){
           return res.status(400).json({success:false,message:"Medical_history_name required"});
        }
        await connection.query(`UPDATE medical_history_options SET name = ? WHERE id=?`,[name,id]);

        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[id,'super_admin','medical_history','update',req.user.id,name]);

        await connection.query(`UPDATE clinic_medical_history_options SET name = ? WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[name,id]);
        const [ids] = await connection.query(`SELECT id FROM clinic_medical_history_options  WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,[id])

         res.status(200).json({success:true,message:"medical_history_option Updated"});
         (async()=>{
          try{
           if(ids.length>0){
             
            for(const item of ids){
              await connection.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[item.id,'clinic','medical_history','update',req.user.id,name]);
            }
           }
          }catch (err) {
        console.error("Background task error:", err);
      }
         })();
      }
      else{
        const [getid] =await connection.query(`INSERT INTO medical_history_options(name) VALUES(?)`,[name]);

        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[getid.insertId,'super_admin','medical_history','new',req.user.id,name]);

        const [getclinicIds] =await connection.query(`SELECT id FROM clinics WHERE delete_status=0`,[]);
        if(getclinicIds.length===0){
          return res.status(200).json({success:true,message:"Medication history Added"});
        }
       res.status(200).json({success:true,message:"medical_history_option Added"});
       (async()=>{
             try{
                  for (const clinic of getclinicIds) {
         const [newid] =  await connection.query(`INSERT INTO clinic_medical_history_options(main_catalog_id,clinic_id,name) VALUES(?,?,?)`,[getid.insertId,clinic.id,name]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
          VALUES (?,?,?,?,?,?)`,[newid.insertId,'clinic','medical_history','new',req.user.id,name]);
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
const getAllMedicalHistoryOptions = async (req,res,next)=>{
  const currentUser = req.user;
  console.log(req.user);
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_medical_history_options
                                     WHERE clinic_id=? AND delete_status=0
                                     ORDER BY  status ASC,name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM medical_history_options WHERE delete_status=0 ORDER BY name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting medical_history_options:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getAllMedicalHistoryOptionsForApt = async (req,res,next)=>{
  const currentUser = req.user;
  console.log(req.user);
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_medical_history_options
                                  WHERE clinic_id=? AND delete_status=0 AND status=0 
                                  ORDER BY name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM medical_history_options WHERE delete_status=0 ORDER BY name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting medical_history_options:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}

// const getAllMedicalHistoryOptionszero = async (req,res,next)=>{
//   const currentUser = req.user;
//   console.log(req.user);
//    try{
//     let getmeds=[];
// const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
//       if(clinic_id){
//         [getmeds]= await db.query(`SELECT * FROM clinic_medical_history_options WHERE clinic_id=? AND delete_status=0 AND status=0`,[clinic_id]);
//       }
//       else{
//         [getmeds]= await db.query(`SELECT * FROM medical_history_options WHERE delete_status=0`,[]);
//       }
//       return res.status(200).json({success:true,data:getmeds});
//     }
//      catch (error) {
//     console.error('Error getting medical_history_options:', error);
 //   // return res.status(500).json({ success: false, message: 'Internal server error' });
    // next(error);
//   }
// }
const deleteMedicalHistoryOptionById = async (req, res,next) => { 
  const { id } = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  try {
    if(clinic_id){
       await  db.query(`UPDATE clinic_medical_history_options SET delete_status=1 WHERE id=?`,[id]);
    }
    else{
    const [result] = await db.query('UPDATE medical_history_options SET delete_status=1 WHERE id = ?', [id]);
    await  db.query(`UPDATE clinic_medical_history_options SET delete_status=1 WHERE main_catalog_id=?`,[id]);
    if (result.affectedRows === 0) {
      return res.status().json({ success: false, message: "medical_history_options not found." });
    }
  }

    res.json({
      success: true,
      message: "medical_history_option deleted successfully."
    });
  } catch (error) {
    console.error("Error deleting medical_history_option by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
const updateseveritystatus = async (req, res,next) => { 
  const { id,status } = req.body;

  if(status===null || status===undefined || !id){
return res.status(400).json({success:false,message:"id or status is missing"});
  }
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  try {
    if(clinic_id){
       await  db.query(`UPDATE clinic_medical_history_options SET severity_status=? WHERE id=?`,[status,id]);
    }
    else{
    const [result] = await db.query('UPDATE medical_history_options SET severity_status=? WHERE id = ?', [status,id]);
    await db.query('UPDATE clinic_medical_history_options SET severity_status=? WHERE main_catalog_id = ?', [status,id]);
    if (result.affectedRows === 0) {
      return res.status(200).json({ success: false, message: "medical_history_options not found." });
    }
  }

    res.json({
      success: true,
      message: "status updated successfully."
    });
  } catch (error) {
    console.error("Error updating status by ID:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};


// const addOrUpdateMedicalHistoryOption = async (req, res,next) => {
//   const currentUser=req.user;
//   if(![1,6].includes(currentUser.role_id)){
//     return res.status(409).json({success:false,message:"unauthorized,only superadmin and executive can accesss"})
//   }
//    const { id, name} = req.body;
//   try {
//       if(id){
//         if(!name){
//            return res.status(400).json({success:false,message:"Medical_history_name required"});
//         }
//         await db.query(`UPDATE medical_history_options SET name = ? WHERE id=?`,[name,id]);

//         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
//           VALUES (?,?,?,?,?,?)`,[id,'super_admin','medical_history','update',req.user.id,name]);

//          res.status(200).json({success:true,message:"medical_history_option Updated"});
//       }
//       else{
//         const [getid] =await db.query(`INSERT INTO medical_history_options(name) VALUES(?)`,[name]);

//         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name)
//           VALUES (?,?,?,?,?,?)`,[getid.insertId,'super_admin','medical_history','new',req.user.id,name]);

//        res.status(200).json({success:true,message:"medical_history_option Added"});
//     }
//    } catch (error) {
//     console.error('Error in add Or Update medical_history:', error);
   //  // return res.status(500).json({ success: false, message: 'Internal server error' });
    // next(error);
//   }
// };
// const getAllMedicalHistoryOptions = async (req,res,next)=>{
//   const currentUser = req.user;
//    try{
//     let getmeds=[];
    
//         [getmeds]= await db.query(`SELECT * FROM medical_history_options WHERE delete_status=0`,[]);
     
//       return res.status(200).json({success:true,data:getmeds});
//     }
//      catch (error) {
//     console.error('Error getting medical_history_options:', error);
//  //   return res.status(500).json({ success: false, message: 'Internal server error' });
// next(error);
//   }
// }
const getAllMedicalHistoryOptionszero = async (req,res,next)=>{
  const currentUser = req.user;
  console.log(req.user);
   try{
    let getmeds=[];
        [getmeds]= await db.query(`SELECT * FROM medical_history_options WHERE delete_status=0 ORDER BY name ASC`,[]);
      
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting medical_history_options:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getMedicalHistoryOptionById = async (req, res,next) => {
  const { id } = req.params;

  try {
    const [rows] = await db.query('SELECT * FROM medical_history_options WHERE id = ?', [id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Medical history option not found." });
    }

    res.json({
      success: true,
      message: "Medical history option fetched successfully.",
      data: rows[0]
    });
  } catch (error) {
    console.error("Error fetching medical history option by id:", error);
    // res.status(500).json({ success: false, message: "Server error." });
    next(error);
  }
};
 
// const deleteAllMedicalHistoryOptions = async (req, res,next) => {
//   try {
//     await db.query('UPDATE medical_history_options SET delete_status=0 WHERE id>0');
    
//     res.json({
//       success: true,
//       message: "All medical history options deleted successfully."
//     });
//   } catch (error) {
//     console.error("Error deleting all medical history options:", error);
//  //   res.status(500).json({ success: false, message: "Server error." });
// next(error);
//   }
// };

// const deleteMedicalHistoryOptionById = async (req, res,next) => { 
//   const { id } = req.body;
//   try {
//     const [result] = await db.query('UPDATE medical_history_options SET delete_status=1 WHERE id = ?', [id]);
//     if (result.affectedRows === 0) {
//       return res.status().json({ success: false, message: "medical_history_options not found." });
//     }
//     res.json({
//       success: true,
//       message: "medical_history_option deleted successfully."
//     });
//   } catch (error) {
//     console.error("Error deleting medical_history_option by ID:", error);
  //  // res.status(500).json({ success: false, message: "Server error." });
    // next(error);
//   }
// };
// const updateseveritystatus = async (req, res,next) => { 
//   const { id,status } = req.body;

//   if(status===null || status===undefined || !id){
// return res.status(400).json({success:false,message:"id or status is missing"});
//   }
//   try {
//     const [result] = await db.query('UPDATE medical_history_options SET severity_status=? WHERE id = ?', [status,id]);
//     if (result.affectedRows === 0) {
//       return res.status(200).json({ success: false, message: "medical_history_options not found." });
//     }
//     res.json({
//       success: true,
//       message: "status updated successfully."
//     });
//   } catch (error) {
//     console.error("Error updating status by ID:", error);
//    // res.status(500).json({ success: false, message: "Server error." });
// next(error);
//   }
// };


module.exports = { addOrUpdateMedicalHistoryOption,
   getAllMedicalHistoryOptions,
   getAllMedicalHistoryOptionsForApt,
    getMedicalHistoryOptionById, 
   // deleteAllMedicalHistoryOptions,
     deleteMedicalHistoryOptionById,
    updateseveritystatus,
    getAllMedicalHistoryOptionszero
   };
