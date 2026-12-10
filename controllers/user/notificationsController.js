const db = require("../../db");

const getallNotifications1 = async (req, res,next) => {
  const user_id = req.user.id;

  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing user_id" });
  }
 
  try {
    const [getnotifications] = await db.query(`SELECT id, type,title,body,clinic_id,view_status,count_status,created_at
         FROM notifications WHERE user_id =? ORDER BY created_at DESC`,[user_id]);
    const [[getnotificationscount]] = await db.query(`SELECT COUNT (id) AS active_notifications
         FROM notifications WHERE user_id =? AND view_status=0`,[user_id]);
       
    res.status(200).json({
      success: true,
      message: "Notifications Fetched Successfully",
      count:getnotificationscount.active_notifications,
      notifications:getnotifications
    });
  } catch (error) {
    console.error("Error:", error);
    // res.status(500).json({ success: false, message: "Error Fetching Notifications" });
    next(error);
  } 
};
const getallNotifications = async (req, res,next) => {
  const user_id = req.user.id;
  
  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing user_id" });
  }
  let clinic_id;
  if([2,3,4,5].includes(req.user.role_id)){
    clinic_id=req.user.branch_id;
  }
    
  try {

    let query=  `SELECT 
    id, type, title, body, clinic_id, view_status, count_status,created_at AS cr,type_id,
    CASE
        WHEN TIMESTAMPDIFF(SECOND, created_at, NOW()) < 60 
            THEN CONCAT(TIMESTAMPDIFF(SECOND, created_at, NOW()), ' sec ago')
        WHEN TIMESTAMPDIFF(MINUTE, created_at, NOW()) < 60 
            THEN CONCAT(
                TIMESTAMPDIFF(MINUTE, created_at, NOW()), ' ',
                CASE WHEN TIMESTAMPDIFF(MINUTE, created_at, NOW()) = 1 THEN 'min ago' ELSE 'mins ago' END
            )
        WHEN TIMESTAMPDIFF(HOUR, created_at, NOW()) < 24 
            THEN CONCAT(
                TIMESTAMPDIFF(HOUR, created_at, NOW()), ' ',
                CASE WHEN TIMESTAMPDIFF(HOUR, created_at, NOW()) = 1 THEN 'hour ago' ELSE 'hours ago' END
            )
        WHEN TIMESTAMPDIFF(DAY, created_at, NOW()) < 30 
            THEN CONCAT(
                TIMESTAMPDIFF(DAY, created_at, NOW()), ' ',
                CASE WHEN TIMESTAMPDIFF(DAY, created_at, NOW()) = 1 THEN 'day ago' ELSE 'days ago' END
            )
        WHEN TIMESTAMPDIFF(MONTH, created_at, NOW()) < 12 
            THEN CONCAT(
                TIMESTAMPDIFF(MONTH, created_at, NOW()), ' ',
                CASE WHEN TIMESTAMPDIFF(MONTH, created_at, NOW()) = 1 THEN 'month ago' ELSE 'months ago' END
            )
        ELSE CONCAT(
            TIMESTAMPDIFF(YEAR, created_at, NOW()), ' ',
            CASE WHEN TIMESTAMPDIFF(YEAR, created_at, NOW()) = 1 THEN 'year ago' ELSE 'years ago' END
        )
    END AS created_at 
        FROM notifications
        WHERE user_id = ?
        
`;
let params =  [user_id];
if(clinic_id) {
  query+=` AND clinic_id=? `;
  params.push(clinic_id);
}
 query+=` ORDER BY cr DESC`
 let countquery=  `SELECT COUNT(id) AS active_notifications
     FROM notifications WHERE user_id = ? AND count_status = 0`  ;

let countparams =  [user_id];
if(clinic_id) {
  countquery+=` AND clinic_id=? `;
  countparams.push(clinic_id);
}
    const [notifications, [countRow]] = await Promise.all([
  // db.query(
  //   `SELECT id, type, title, body, clinic_id, view_status, count_status, created_at
  //    FROM notifications WHERE user_id = ? ORDER BY created_at DESC`,
  //   [user_id]
  // ),
   db.query(query
   ,
    params
  ),
  db.query(
    countquery,
    countparams
  )
]);
  

   return  res.status(200).json({
  success: true,
  message: "Notifications Fetched Successfully",
  count: countRow[0].active_notifications,
  notifications: notifications[0],
});
  } catch (error) {
    console.error("Error:", error);
    // res.status(500).json({ success: false, message: "Error Fetching Notifications" });
    next(error);
  } 
};
const changeNotificationstatus = async (req, res,next) => {
  const user_id = req.user.id;
  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing user_id" });
  }
  try {
     await db.query(`UPDATE notifications SET count_status=1
        WHERE user_id =?`,[user_id]);
    res.status(200).json({
      success: true,
      message: "Notifications Updated Successfully",
    });
  } catch (error) {
    console.error("Error:", error);
    // res.status(500).json({ success: false, message: "Error Updating Notifications" });
    next(error);
  } 
};
const changeNotificationviewstatus = async (req, res,next) => {
  const {id} = req.body;
  if ( !id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing user_id or id" });
  }
  try {
     await db.query(`UPDATE notifications SET view_status=1
        WHERE id =?`,[id]);
    res.status(200).json({
      success: true,
      message: "Notifications status Updated Successfully",
    });
  } catch (error) {
    console.error("Error:", error);
    // res.status(500).json({ success: false, message: "Error Updating Notification status" });
    next(error);
  } 
};
const deleteNotification = async (req, res,next) => {
  const id = req.body?req.body.id:null;
  const user_id=req.user.id;
  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing type or user_id" });
  }
  try {
    
      if(id){
     await db.query(`DELETE FROM notifications 
        WHERE id =?`,[id]);
     }
     else {
        await db.query(`DELETE FROM notifications 
        WHERE user_id =?`,[user_id]);
    }
    
    res.status(200).json({
      success: true,
      message: "Notifications deleted Successfully",
    });
  } catch (error) {
    console.error("Error:", error);
    // res.status(500).json({ success: false, message: "Error Deleting Notifications" });
    next(error);
  } 
};
module.exports = {getallNotifications,changeNotificationstatus,deleteNotification,changeNotificationviewstatus};