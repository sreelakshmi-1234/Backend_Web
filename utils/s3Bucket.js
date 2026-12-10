const { S3Client, PutObjectCommand,DeleteObjectCommand,CopyObjectCommand,ListObjectsV2Command } = require('@aws-sdk/client-s3');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();
const heicConvert = require('heic-convert');

const s3Client = new S3Client({
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  },
  region: process.env.AWS_DEFAULT_REGION
});


async function uploadToS3(buffer, folder, originalName,mimetype=null) {

   let inputBuffer = buffer;

  
  if (
    mimetype === 'image/heic' ||
    mimetype === 'image/heif' ||
    originalName.toLowerCase().endsWith('.heic')
  ) {
    inputBuffer = await heicConvert({
      buffer,
      format: 'JPEG',
      quality: 0.8
    });
  }
  const ext = path.extname(originalName) || '.jpg';
  const fileName = `${Date.now()}-${uuidv4().slice(0, 8)}${ext}`;
  const s3Key = folder ? `${folder}/${fileName}` : fileName;

  const processedImage = await sharp(inputBuffer)
    .resize(1200, 800, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();

  await s3Client.send(new PutObjectCommand({
    Bucket: process.env.AWS_BUCKET,
    Key: s3Key,
    Body: processedImage,
    ContentType: 'image/jpeg'
  }));

  return {
    file_path: `https://${process.env.AWS_BUCKET}.s3.${process.env.AWS_DEFAULT_REGION}.amazonaws.com/${s3Key}`,
    file_name: s3Key
  };
}
const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];

async function uploadToS3NoResize(buffer, folder, filename, mimetype) {
  if (!ALLOWED_TYPES.includes(mimetype)) {
    throw new Error(`File type not allowed: ${mimetype}`);
  }

  const key = `${folder}/${Date.now()}-${path.basename(filename)}`;

  const command = new PutObjectCommand({
    Bucket: process.env.AWS_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: mimetype,
  });

  await s3Client.send(command);

  return {
    file_key: key,
    file_url: `https://${process.env.AWS_BUCKET}.s3.amazonaws.com/${key}`
  };
}

function singleImageUpload(folder = '', fieldName = 'image', maxSizeMB = 10) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxSizeMB * 1024 * 1024 }
  }).single(fieldName);

  return [
    upload,
    async (req, res, next) => {
      if (!req.file) return next(); 
      try {
         const folderPath = typeof folder === 'function' ? folder(req) : folder;
        const result = await uploadToS3(req.file.buffer, folderPath, req.file.originalname);
        req.fileData = result; 
        next(); 
      } catch (error) {
        next(error); 
      }
    }
  ];
}


function multipleImagesUpload(folder = '', fieldName = 'images', maxCount = 5, maxSizeMB = 10) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxSizeMB * 1024 * 1024 }
  }).array(fieldName, maxCount);

  return [
    upload,
    async (req, res) => {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: 'No files uploaded' });
      }

      try {
        const uploadedFiles = [];
        for (const file of req.files) {
          const result = await uploadToS3(file.buffer, folder, file.originalname);
          uploadedFiles.push(result);
        }
        res.json({ success: true, uploaded: uploadedFiles });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  ];
}

async function deleteFileFromS3(fileKey) {
  if (!fileKey) throw new Error('File key is required');

  const deleteParams = {
    Bucket: process.env.AWS_BUCKET,
    Key: fileKey
  };

  await s3Client.send(new DeleteObjectCommand(deleteParams));
}


async function moveFileOnS3(sourceKey, destinationKey) {
  const bucketName = process.env.AWS_BUCKET;

  // 1. Copy the file
  await s3Client.send(new CopyObjectCommand({
    Bucket: bucketName,
    CopySource: `${bucketName}/${sourceKey}`,
    Key: destinationKey,
  }));

  // 2. Delete the old file
  await s3Client.send(new DeleteObjectCommand({
    Bucket: bucketName,
    Key: sourceKey,
  }));

  return `https://${bucketName}.s3.${process.env.AWS_DEFAULT_REGION}.amazonaws.com/${destinationKey}`;
}

//Fetch files from S3 bucket
async function getFilesFromS3(folderPath){
    let isTruncated = true;
    let nextToken = undefined;
    let referralSources=[];
	while(isTruncated){
		const params = {
		  Bucket: process.env.AWS_BUCKET,
		  Prefix: folderPath,
		  NexToken: nextToken
		};
	
		try {
		  const command = new ListObjectsV2Command(params);
		  const response = await s3Client.send(command);
		  if (response.Contents) {
			for (const file of response.Contents) {
			  if(file.Key!==folderPath){
					referralSources.push(file.Key.substring(folderPath.length));
			  }
			}
		  }
		  isTruncated = response.IsTruncated;
		  NexToken = response.NextContinuationToken;
		} catch (error) {
		  console.error("Error fetching objects from S3:", error);
		  break;
		}        
	}
	return referralSources;
};
module.exports = { singleImageUpload, multipleImagesUpload,deleteFileFromS3,moveFileOnS3 ,uploadToS3,uploadToS3NoResize, getFilesFromS3};
