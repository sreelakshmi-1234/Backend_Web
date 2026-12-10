const db = require('../../db');

const addOrUpdateMedication = async (req, res,next) => {
  const currentUser=req.user;
   const { id, medication_name, price=0 } = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
   
  try {
    if(clinic_id){
      if(id){
        let updateclinicquery = `UPDATE clinic_medications SET updated_by=1,`
        let updateclinicparams = [];
        if(medication_name){
         updateclinicquery+=`medication_name=?, `;
         updateclinicparams.push(medication_name);
        }
        if(price!==undefined){
          updateclinicquery+=`price=?, `;
         updateclinicparams.push(price);
        }
        if(updateclinicparams.length ===0){
           return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updateclinicquery+=`updated_at= NOW() WHERE id=? `;
         updateclinicparams.push(id);
         await db.query(updateclinicquery,updateclinicparams);
         const [[getmed]]= await db.query(`SELECT medication_name ,price FROM clinic_medications WHERE id=?`,[id]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`,[id,'clinic','medications','update',req.user.id,getmed.medication_name,getmed.price]);
         return res.status(200).json({success:true,message:"Medication Updated"});
      }
      else{
        let created_by=1;
        let [clinicInsertQuery] = await db.query(`INSERT INTO clinic_medications(clinic_id,medication_name,price,created_by) VALUES(?,?,?,?)`,[clinic_id,medication_name,price,created_by]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,name,price,updated_type,user_id)
          VALUES (?,?,?,?,?,?,?)`,[clinicInsertQuery.insertId,'clinic','medications',medication_name,price,'new',req.user.id]);
         return res.status(200).json({success:true,message:"Medication Added Successfully"});
      }
    }
    else{
      if(id){
        // if(!medication_name){
        //    return res.status(400).json({success:false,message:"Medication_name required"});
        // }
       // await db.query(`UPDATE medications SET medication_name = ? WHERE id=?`,[medication_name,id]);
        let updatequery = `UPDATE medications SET `
        let updateparams = [];
        let catalog_update = `UPDATE clinic_medications SET `
        let clinicupdateparams = [];
        if(medication_name){
         updatequery+=`medication_name=?, `;
         updateparams.push(medication_name);
         catalog_update+=`medication_name=?, `;
         clinicupdateparams.push(medication_name);
        }
        if(price !== null && price !==undefined){
          updatequery+=`price=?, `;
         updateparams.push(price);
         catalog_update+=`price=?, `;
         clinicupdateparams.push(price);
        }
        if(updateparams.length ===0){
           return res.status(400).json({ success: false, message: 'No values to update' });
        }
        updatequery+=`updated_at= NOW() WHERE id=? `;
         updateparams.push(id);
         await db.query(updatequery,updateparams);
        const [[getmed]] = await db.query( `SELECT medication_name,price FROM medications WHERE id=?`,[id]);
         
          await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`,[id,'super_admin','medications','new',req.user.id,getmed.medication_name,getmed.price]);

         catalog_update+=`updated_at= NOW() WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`;
         clinicupdateparams.push(id);
         await db.query(catalog_update,clinicupdateparams);
         const [getids] = await db.query(`SELECT id FROM clinic_medications WHERE main_catalog_id=? AND created_by=0 AND updated_by=0`,
          [id]
         )
         
         res.status(200).json({success:true,message:"Medication Updated"});
         (async()=>{
          try{
            if(getids.length>0){
              for(const item of getids){
                const [[getitem]] =await db.query(`SELECT id,medication_name,price FROM clinic_medications WHERE id=?`,[item.id]);
                await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`,[item.id,'clinic','medications','update',req.user.id,getitem.medication_name,getitem.price]);
              }
            }
          }catch (err) {
        console.error("Background task error:", err);
      }
         })();
      }
      else{
        const [getid] = await db.query(`INSERT INTO medications(medication_name,price) VALUES(?,?)`,[medication_name,price]);
        await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`,[getid.insertId,'super_admin','medications','new',req.user.id,medication_name,price]);
        const [getclinicIds] =await db.query(`SELECT id FROM clinics WHERE delete_status=0`,[]);
        if(getclinicIds.length===0){
          return res.status(200).json({success:true,message:"Medication Added"});
        }
        for (const clinic of getclinicIds) {
         const [insert] =  await db.query(`INSERT INTO clinic_medications(main_catalog_id,clinic_id,medication_name,price) VALUES(?,?,?,?)`,[getid.insertId,clinic.id,medication_name,price]);
         await db.query(`INSERT INTO catalog_update_history (catalog_id,catalog_type,type,updated_type,user_id,name,price)
          VALUES (?,?,?,?,?,?,?)`,[insert.insertId,'clinic','medications','new',req.user.id,medication_name,price]);
      }
      return res.status(200).json({success:true,message:"Medication Added"});
    }

   }} catch (error) {
    console.error('Error in addOrUpdateMedication:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
};

// const addOrUpdateMedication = async (req, res,next) => {
//   const currentUser=req.user;
//    const { id, medication_name, price=0 } = req.body;
// const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
   
//   try {
//     if(clinic_id){
//       if(id){
//         let updateclinicquery = `UPDATE clinic_medications SET `
//         let updateclinicparams = [];
//         if(medication_name){
//          updateclinicquery+=`medication_name=?, `;
//          updateclinicparams.push(medication_name);
//         }
//         if(price){
//           updateclinicquery+=`price=?, `;
//          updateclinicparams.push(price);
//         }
//         if(updateclinicparams.length ===0){
//            return res.status(400).json({ success: false, message: 'No values to update' });
//         }
//         updateclinicquery+=`updated_at= NOW() WHERE id=? `;
//          updateclinicparams.push(id);
//          await db.query(updateclinicquery,updateclinicparams);
//          return res.status(200).json({success:true,message:"Medication Updated"});
//       }
//       else{
//         let created_by=1;
//         let clinicInsertQuery = await db.query(`INSERT INTO clinic_medications(clinic_id,medication_name,price,created_by) VALUES(?,?,?,?)`,[clinic_id,medication_name,price,created_by]);
//          return res.status(200).json({success:true,message:"Medication Added Successfully"});
//       }
//     }
//     else{
//       if(id){
//         if(!medication_name){
//            return res.status(400).json({success:false,message:"Medication_name required"});
//         }
//         let medquery = `UPDATE medications SET `;
//         let medparams = [];
//         let cmedquery = `UPDATE clinic_medications SET `
//         let cmedparams = [];
//         if(medication_name){
//           medquery+= ` medication_name = ?, `;
//           medparams.push(medication_name);
//           cmedquery+= ` medication_name = ?, `;
//           cmedparams.push(medication_name);
//         }
//         if(price){
//           medquery+= ` price = ?, `;
//           medparams.push(price);
//            cmedquery+= ` price = ?, `;
//           cmedparams.push(price);
//         }
//         medquery+=`updated_at=NOW() WHERE id=?`;
//         medparams.push(id);
//         medquery+=`updated_at=NOW() WHERE id=?`;
//         if(medparams.length<2){
//           return res.status(200).json({success:true,message:"no feilds to update"});
//         }
//         await db.query(medquery,medparams);
//         await db.query(cmedquery,cmedparams);
//        // await db.query(`UPDATE medications SET medication_name = ? WHERE id=?`,[medication_name,id]);
//        //await db.query(`UPDATE clinic_medications SET medication_name = ? WHERE medication_name=? AND created_by=0`,[medication_name,medication_name]);
//         return res.status(200).json({success:true,message:"Medication Updated"});
//       }
//       else{
//         await db.query(`INSERT INTO medications(medication_name) VALUES(?)`,[medication_name]);
//         const [getclinicIds] =await db.query(`SELECT id FROM clinics WHERE delete_status=0`,[]);
//         if(getclinicIds.length===0){
//           return res.status(200).json({success:true,message:"Medication Added"});
//         }
//         for (const clinic of getclinicIds) {
//           await db.query(`INSERT INTO clinic_medications(clinic_id,medication_name) VALUES(?,?)`,[clinic.id,medication_name]);
//       }
//       return res.status(200).json({success:true,message:"Medication Added"});
//     }

//    }} catch (error) {
//     console.error('Error in addOrUpdateMedication:', error);
//     //return res.status(500).json({ success: false, message: 'Internal server error' });
// next(error);
//   }
// };

const deleteMedication = async (req, res,next) => {
  const currentUser = req.user;

  const { id } = req.body;
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  try {
    if(clinic_id){
      await db.query('UPDATE clinic_medications SET delete_status=1 WHERE id = ?', [id]);
    }
    else{
    const [exists] = await db.query('SELECT id FROM medications WHERE id = ?', [id]);
    if (exists.length === 0) {
      return res.status(404).json({ success: false, message: 'Medication not found' });
    }

    await db.query('UPDATE medications SET delete_status=1 WHERE id = ?', [id]);
    await db.query('UPDATE clinic_medications SET delete_status=1 WHERE main_catalog_id = ?', [id]);
  }
   
    return res.json({ success: true, message: 'Medication deleted successfully' });
  } catch (error) {
    console.error('Error deleting medication:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
};
const getMedById = async (req,res,next)=>{
  const {id} = req.body;
  if(!id || id=== null || id === undefined){
    return res.status(200).json({success:true,message:"missing required feilds"});
  }
    try{
      [meds] = await db.query(
        'SELECT * FROM medications WHERE status = 0  AND id= ?',
        [id]
      );
      if (meds.length === 0) {
        return res.status(200).json({ success: true, message: 'Medication not found' });
      }
      return res.json({ success: true, data: meds[0] });
    }
     catch (error) {
    console.error('Error getting medication:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
  
}
const getAllMeds = async (req,res,next)=>{
  const currentUser = req.user;
   try{
    let getmeds=[];
const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if(clinic_id){
        [getmeds]= await db.query(`SELECT * FROM clinic_medications
                                   WHERE clinic_id=? AND delete_status=0 
                                   ORDER BY  status ASC,medication_name ASC`,[clinic_id]);
      }
      else{
        [getmeds]= await db.query(`SELECT * FROM medications WHERE delete_status=0 ORDER BY medication_name ASC`,[]);
      }
      return res.status(200).json({success:true,data:getmeds});
    }
     catch (error) {
    console.error('Error getting medication:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}
const getAllMedszero = async (req,res,next)=>{
  const currentUser = req.user;
   try{
    let getmeds=[];
    const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    let billingStatus = 0;
    if(clinic_id){
      [getmeds]= await db.query(`SELECT * FROM clinic_medications 
                                  WHERE clinic_id=? AND delete_status=0 AND status=0
                                  ORDER BY status ASC, medication_name ASC `,[clinic_id]);
      const [[clinicData]] = await db.query(`SELECT medication_billing_status FROM clinics WHERE id=? AND delete_status=0`,[clinic_id]);
      billingStatus = clinicData?.medication_billing_status || 0;
    }
    else{
      [getmeds]= await db.query(`SELECT * FROM medications WHERE delete_status=0
                                 ORDER BY medication_name ASC`,[]);
    }
    return res.status(200).json({success:true,data:getmeds,medication_billing_status:billingStatus});
  }
   catch (error) {
    console.error('Error getting medication:', error);
    // return res.status(500).json({ success: false, message: 'Internal server error' });
    next(error);
  }
}

const addMedicationtemplate = async (req, res, next) => {
  const { medications, title, template_id } = req.body;

  if (!Array.isArray(medications) || medications.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Missing medications",
    });
  }

  let connection;
  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection addtreatmentmedications");

    await connection.beginTransaction();

    let targetTemplateId = template_id ? Number(template_id) : null;
    if (!targetTemplateId) {
      const [[gettemplateid]] = await connection.query(
        `SELECT COALESCE(MAX(template_id), 0) AS max_temp_id FROM medication_templates`
      );
      targetTemplateId = (gettemplateid?.max_temp_id || 0) + 1;
    } else {
      await connection.query(
        "DELETE FROM medication_templates WHERE template_id = ?",
        [targetTemplateId]
      );
    }

    for (const med of medications) {
      let {
        medication_id,
        medication_name,
        dosage_intake_timing,
        frequency,
        dosage_quantity,
        days,
        price,
        notes,
      } = med;

      if ((!medication_id || Number(medication_id) === 0) && medication_name && String(medication_name).trim()) {
        const trimmedName = String(medication_name).trim();
        const [[existingMed]] = await connection.query(
          `SELECT id, price FROM medications WHERE LOWER(medication_name) = LOWER(?) AND delete_status = 0 LIMIT 1`,
          [trimmedName]
        );
        if (existingMed) {
          medication_id = existingMed.id;
          if (price === undefined || price === null || price === 0) {
            price = existingMed.price;
          }
        } else {
          const [newMed] = await connection.query(
            `INSERT INTO medications(medication_name, price) VALUES(?, ?)`,
            [trimmedName, price || 0]
          );
          medication_id = newMed.insertId;

          const [allClinics] = await connection.query(
            `SELECT id FROM clinics WHERE delete_status = 0`
          );
          for (const clinic of allClinics) {
            await connection.query(
              `INSERT INTO clinic_medications(main_catalog_id, clinic_id, medication_name, price) VALUES(?, ?, ?, ?)`,
              [medication_id, clinic.id, trimmedName, price || 0]
            );
          }
        }
      }

      if (
        !medication_id ||
        !dosage_intake_timing ||
        !frequency ||
        !dosage_quantity ||
        days === undefined
      ) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Missing required fields in one of the medications",
        });
      }

      const columns = [
        "template_id",
        "title",
        "medication_id",
        "dosage_intake_timing",
        "frequency",
        "dosage_quantity",
        "days",
      ];
      const values = [
        targetTemplateId,
        title,
        medication_id,
        JSON.stringify(dosage_intake_timing),
        frequency,
        dosage_quantity,
        days,
      ];

      if (price !== undefined && price !== null) {
        columns.push("price");
        values.push(price);
      }

      if (notes && notes.trim() !== "") {
        columns.push("notes");
        values.push(notes.trim());
      }

      const placeholders = columns.map(() => "?").join(", ");
      const sql = `INSERT INTO medication_templates (${columns.join(
        ", "
      )}) VALUES (${placeholders})`;

      await connection.query(sql, values);
    }

    await connection.commit();
    res.status(201).json({
      success: true,
      message: `Medications Template ${template_id ? "updated" : "added"} successfully`,
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Add medication_template error:", err);
    next(err);
  } finally {
    if (connection) connection.release();
  }
};

const getMedicationTemplates = async (req, res, next) => {
  const template_id = req.body?.template_id ?? null;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;

  try {
    let sql;
    let params = [];
    let medication_billing_status = [];

    if (clinic_id) {
      [medication_billing_status] = await db.query(
        `SELECT medication_billing_status FROM clinics WHERE id=? AND delete_status=0`,
        [clinic_id]
      );
      sql = `
        SELECT 
          mt.id,
          mt.template_id,
          mt.title,
          mt.medication_id,
          COALESCE(
            (SELECT cm.medication_name FROM clinic_medications cm WHERE cm.id = mt.medication_id AND cm.clinic_id = ? LIMIT 1),
            (SELECT cm.medication_name FROM clinic_medications cm WHERE cm.main_catalog_id = mt.medication_id AND cm.clinic_id = ? LIMIT 1),
            (SELECT cm.medication_name FROM clinic_medications cm WHERE cm.id = mt.medication_id LIMIT 1),
            (SELECT m.medication_name FROM medications m WHERE m.id = mt.medication_id LIMIT 1),
            ''
          ) AS medication_name,
          COALESCE(
            (SELECT cm.price FROM clinic_medications cm WHERE cm.id = mt.medication_id AND cm.clinic_id = ? LIMIT 1),
            (SELECT cm.price FROM clinic_medications cm WHERE cm.main_catalog_id = mt.medication_id AND cm.clinic_id = ? LIMIT 1),
            (SELECT cm.price FROM clinic_medications cm WHERE cm.id = mt.medication_id LIMIT 1),
            (SELECT m.price FROM medications m WHERE m.id = mt.medication_id LIMIT 1),
            mt.price,
            0
          ) AS price,
          mt.dosage_intake_timing,
          mt.frequency,
          mt.dosage_quantity,
          mt.days,
          mt.notes
        FROM medication_templates mt
      `;
      params = [clinic_id, clinic_id, clinic_id, clinic_id];
    } else {
      sql = `
        SELECT 
          mt.id,
          mt.template_id,
          mt.title,
          mt.medication_id,
          COALESCE(
            (SELECT m.medication_name FROM medications m WHERE m.id = mt.medication_id LIMIT 1),
            (SELECT cm.medication_name FROM clinic_medications cm WHERE cm.id = mt.medication_id LIMIT 1),
            ''
          ) AS medication_name,
          COALESCE(
            (SELECT m.price FROM medications m WHERE m.id = mt.medication_id LIMIT 1),
            (SELECT cm.price FROM clinic_medications cm WHERE cm.id = mt.medication_id LIMIT 1),
            mt.price,
            0
          ) AS price,
          mt.dosage_intake_timing,
          mt.frequency,
          mt.dosage_quantity,
          mt.days,
          mt.notes
        FROM medication_templates mt
      `;
      params = [];
    }

    if (template_id) {
      sql += " WHERE mt.template_id = ?";
      params.push(template_id);
    }
    sql += " ORDER BY mt.template_id ASC, mt.id ASC";

    const [rows] = await db.query(sql, params);
    const templates = rows.reduce((acc, row) => {
      let template = acc.find((t) => t.template_id === row.template_id);
      if (!template) {
        template = {
          template_id: row.template_id,
          title: row.title,
          created_by: row.created_by,
          medications: [],
        };
        acc.push(template);
      }

      let timing = [];
      if (row.dosage_intake_timing) {
        if (Array.isArray(row.dosage_intake_timing)) {
          timing = row.dosage_intake_timing;
        } else if (typeof row.dosage_intake_timing === "string") {
          try {
            timing = JSON.parse(row.dosage_intake_timing);
          } catch {
            timing = [row.dosage_intake_timing];
          }
        }
      }

      template.medications.push({
        id: row.id,
        medication_id: row.medication_id,
        medication_name: row.medication_name || "",
        dosage_intake_timing: timing,
        frequency: row.frequency || "",
        dosage_quantity: row.dosage_quantity || "",
        days: row.days || 0,
        price: row.price || 0,
        notes: row.notes || "",
      });

      return acc;
    }, []);

    return res.status(200).json({
      success: true,
      data: templates,
      medication_billing_status:
        medication_billing_status[0]?.medication_billing_status || 0,
    });
  } catch (err) {
    console.error("Get templates error:", err);
    next(err);
  }
};

const deleteMedicationTemplate = async (req, res, next) => {
  const template_id = req.body?.template_id ?? null;

  if (!template_id) {
    return res.status(400).json({
      success: false,
      message: "Template ID is required",
    });
  }
  try {
    const [result] = await db.query(
      `DELETE FROM medication_templates WHERE template_id = ?`,
      [template_id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Template not found",
      });
    }
    res.status(200).json({
      success: true,
      message: `Template ${template_id} deleted successfully`,
    });
  } catch (err) {
    console.error("Delete template error:", err);
    next(err);
  }
};





module.exports = {
  addOrUpdateMedication,
  deleteMedication,
  getMedById,
  getAllMeds,
  addMedicationtemplate,
  getMedicationTemplates,
  deleteMedicationTemplate,
  getAllMedszero
};
