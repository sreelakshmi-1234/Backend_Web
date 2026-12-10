const path = require('path');
const fs = require('fs');
const multer = require('multer');


const configureUpload1 = (folderName, fieldName = 'file', maxFileSizeMB = 5) => {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const uploadPath = path.join(__dirname, '../uploads', folderName);
      fs.mkdirSync(uploadPath, { recursive: true }); // Ensure the folder exists
      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const uniqueName = Date.now() + '-' + file.originalname.replace(/\s+/g, '_');
      cb(null, uniqueName);
    }
  });

  const fileFilter = (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxFileSizeMB * 1024 * 1024 }, // Convert MB to bytes
  }).single(fieldName);
};

const configureUpload = (fields) => {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const fieldConfig = fields.find(f => f.name === file.fieldname);
      const folder = fieldConfig?.folder || file.fieldname; // fallback to fieldname if folder not defined
      const uploadPath = path.join(__dirname, '../uploads', folder);
      fs.mkdirSync(uploadPath, { recursive: true });
      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const uniqueName = Date.now() + '-' + file.originalname.replace(/\s+/g, '_');
      cb(null, uniqueName);
    }
  });

  const fileFilter = (req, file, cb) => {
  // Allow JPG, PNG, and PDF files
  const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and PDF files are allowed!'), false);
  }
};


  // Create a custom limits object for each field
  const limits = fields.reduce((acc, field) => {
    acc[field.name] = { fileSize: (field.maxFileSizeMB || 5) * 1024 * 1024 }; // default 5MB if not provided
    return acc;
  }, {});

  return multer({
    storage,
    fileFilter,
    limits,
  }).fields(fields.map(f => ({ name: f.name, maxCount: f.maxCount || 1 })));
};


module.exports = {configureUpload,configureUpload1};
