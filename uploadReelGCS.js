// uploadReelGCS.js - Improved Version

const axios = require('axios');
const { Storage } = require('@google-cloud/storage');
const path = require('path');
const fs = require('fs');

// ================= CONFIGURATION =================
const IG_USER_ID = process.env.IG_USER_ID || '17841476717923374';   // Your Instagram Business User ID
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || 'EAAJddNEZAZAlsBPJDoGzPwSttlbiGK101ZAczZA8OoOxdytXBu2gTycmExTwGT2vIwZCTqFRZB84t2YbyywiRZAbNtsbBvEAoTt8bIyZCpWg81qDd9pos1NKJhTMEq1NECINrZAzKTJS0TYHMvnIZCV0iXoZCMMyb6hyEOcde2m1mFi4suuwvSZBHrXlOZCWai47R';
const GCS_BUCKET_NAME = process.env.GCS_BUCKET_NAME || 'ai-video-uploads';

// Improved path handling - check multiple possible locations
const possibleKeyPaths = [
  path.join(__dirname, 'service_acc.json'),
  path.join(process.cwd(), 'service_acc.json'),
  './service_acc.json'
];

let KEY_FILE = null;
for (const keyPath of possibleKeyPaths) {
  if (fs.existsSync(keyPath)) {
    KEY_FILE = keyPath;
    break;
  }
}

// ================= VALIDATION =================
function validateConfig() {
  const errors = [];

  if (!ACCESS_TOKEN || ACCESS_TOKEN.length < 50) {
    errors.push('❌ Invalid ACCESS_TOKEN. Please provide a valid Meta/Facebook access token.');
  }

  if (!IG_USER_ID) {
    errors.push('❌ Missing IG_USER_ID. Please set your Instagram Business User ID.');
  }

  if (!KEY_FILE) {
    errors.push('❌ Service account file not found in any of these locations:');
    possibleKeyPaths.forEach(p => errors.push(`   - ${p}`));
  }

  if (!GCS_BUCKET_NAME) {
    errors.push('❌ Missing GCS_BUCKET_NAME. Please set your Google Cloud Storage bucket name.');
  }

  if (errors.length > 0) {
    console.error('\n🚨 Configuration Errors:');
    errors.forEach(error => console.error(error));
    console.error('\n💡 Please fix these issues before running the script.\n');
    process.exit(1);
  }

  console.log('✅ Configuration validated successfully');
}

// Initialize Google Cloud Storage with error handling
let storage, bucket;
try {
  validateConfig();
  storage = new Storage({ keyFilename: KEY_FILE });
  bucket = storage.bucket(GCS_BUCKET_NAME);
  console.log(`✅ Connected to GCS bucket: ${GCS_BUCKET_NAME}`);
} catch (error) {
  console.error('❌ Failed to initialize Google Cloud Storage:', error.message);
  process.exit(1);
}

// ===================== FUNCTIONS =====================

// Validate video URL
function isValidUrl(string) {
  try {
    new URL(string);
    return true;
  } catch (_) {
    return false;
  }
}

// Check if bucket has uniform bucket-level access enabled
async function checkBucketAccess() {
  try {
    const [metadata] = await bucket.getMetadata();
    const uniformBucketLevelAccess = metadata.uniformBucketLevelAccess;
    
    if (uniformBucketLevelAccess && uniformBucketLevelAccess.enabled) {
      console.log('ℹ️ Bucket has Uniform Bucket-Level Access enabled');
      return { uniformAccess: true, bucketPublic: metadata.publicAccessPrevention !== 'enforced' };
    }
    
    return { uniformAccess: false, bucketPublic: true };
  } catch (error) {
    console.warn('⚠️ Could not check bucket metadata, assuming standard access');
    return { uniformAccess: false, bucketPublic: true };
  }
}

// Upload buffer directly to GCS with proper access handling
async function uploadToGCS(fileBuffer, fileName) {
  try {
    console.log(`📤 Uploading ${fileName} to GCS...`);
    
    // Check bucket access configuration
    const accessInfo = await checkBucketAccess();
    
    const file = bucket.file(fileName);
    
    // Upload with proper options
    await file.save(fileBuffer, { 
      resumable: false, 
      metadata: {
        contentType: 'video/mp4',
        cacheControl: 'public, max-age=31536000', // Cache for 1 year
      }
    });

    let publicUrl;

    if (accessInfo.uniformAccess) {
      // With uniform bucket-level access, we can't make individual files public
      // The file will be accessible if the bucket allows public access
      publicUrl = `https://storage.googleapis.com/${GCS_BUCKET_NAME}/${fileName}`;
      
      console.log('✅ Successfully uploaded to GCS');
      console.log('ℹ️ Note: Using uniform bucket-level access - ensure bucket allows public read');
      
      // Test if the file is publicly accessible
      try {
        const response = await axios.head(publicUrl, { timeout: 5000 });
        console.log('✅ File is publicly accessible');
      } catch (testError) {
        console.warn('⚠️ File may not be publicly accessible. Check your bucket permissions.');
        console.warn('💡 You may need to make your bucket public or use signed URLs');
        
        // Generate a signed URL as fallback (valid for 24 hours)
        try {
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 24 * 60 * 60 * 1000, // 24 hours
          });
          console.log('🔑 Generated signed URL (valid for 24 hours)');
          publicUrl = signedUrl;
        } catch (signedUrlError) {
          console.error('❌ Could not generate signed URL:', signedUrlError.message);
        }
      }
    } else {
      // Traditional bucket - make the file publicly accessible
      try {
        await file.makePublic();
        console.log('✅ File made publicly accessible');
      } catch (makePublicError) {
        console.warn('⚠️ Could not make file public:', makePublicError.message);
      }
      
      publicUrl = `https://storage.googleapis.com/${GCS_BUCKET_NAME}/${fileName}`;
      console.log('✅ Successfully uploaded to GCS');
    }

    console.log('🌐 Public URL:', publicUrl);
    return publicUrl;
    
  } catch (error) {
    console.error('❌ Error uploading to GCS:', error.message);
    
    // Provide more specific error messages
    if (error.message.includes('uniform bucket-level access')) {
      console.error('💡 Your bucket has Uniform Bucket-Level Access enabled.');
      console.error('💡 Options to fix this:');
      console.error('   1. Make your entire bucket public for read access');
      console.error('   2. Disable Uniform Bucket-Level Access (if possible)');
      console.error('   3. Use signed URLs (automatically attempted above)');
      console.error('🔗 More info: https://cloud.google.com/storage/docs/uniform-bucket-level-access');
    } else if (error.code === 404) {
      console.error('💡 Bucket not found. Please check if the bucket name is correct and exists.');
    } else if (error.code === 403) {
      console.error('💡 Permission denied. Please check your service account permissions.');
    }
    
    throw error;
  }
}

// Check if access token is valid
async function validateAccessToken() {
  try {
    const response = await axios.get(
      `https://graph.facebook.com/v18.0/me`,
      { params: { access_token: ACCESS_TOKEN } }
    );
    console.log('✅ Access token is valid');
    return true;
  } catch (error) {
    console.error('❌ Invalid access token:', error.response?.data?.error?.message || error.message);
    return false;
  }
}

// Publish Reel on Instagram with improved error handling
async function publishReel(videoUrl, caption = 'Automated Reel Upload') {
  try {
    console.log('📱 Starting Instagram Reel upload process...');
    
    // Validate access token first
    const tokenValid = await validateAccessToken();
    if (!tokenValid) {
      throw new Error('Invalid access token. Please refresh your token.');
    }

    // Step 1: Create Media Container
    console.log('📋 Creating media container...');
    const createResp = await axios.post(
      `https://graph.facebook.com/v18.0/${IG_USER_ID}/media`,
      null,
      {
        params: {
          media_type: 'REELS',
          video_url: videoUrl,
          caption: caption,
          share_to_feed: true,
          access_token: ACCESS_TOKEN,
        },
        timeout: 30000, // 30 second timeout
      }
    );

    const containerId = createResp.data.id;
    console.log('✅ Media container created:', containerId);

    // Step 2: Poll until processing finishes (with improved timeout and status checking)
    let status = 'IN_PROGRESS';
    const startTime = Date.now();
    const maxWaitTime = 5 * 60 * 1000; // 5 minutes timeout
    let attempts = 0;

    console.log('⏳ Waiting for video processing to complete...');
    
    while (status !== 'FINISHED') {
      attempts++;
      
      try {
        const statusResp = await axios.get(
          `https://graph.facebook.com/v18.0/${containerId}`,
          { 
            params: { 
              fields: 'status_code,status', 
              access_token: ACCESS_TOKEN 
            },
            timeout: 10000
          }
        );
        
        status = statusResp.data.status_code;
        console.log(`⏳ Status check ${attempts}: ${status}`);

        if (status === 'ERROR') {
          const errorMsg = statusResp.data.status || 'Video processing failed';
          throw new Error(`Video processing error: ${errorMsg}`);
        }

        // Check timeout
        if (Date.now() - startTime > maxWaitTime) {
          throw new Error(`Processing timeout after ${maxWaitTime/1000} seconds. The video may still be processing.`);
        }

        if (status !== 'FINISHED') {
          // Progressive backoff: wait longer between checks as time goes on
          const waitTime = Math.min(5000 + (attempts * 1000), 15000);
          await new Promise(resolve => setTimeout(resolve, waitTime));
        }
        
      } catch (axiosError) {
        if (axiosError.response?.status === 429) {
          console.log('⚠️ Rate limit hit, waiting longer...');
          await new Promise(resolve => setTimeout(resolve, 30000));
        } else {
          throw axiosError;
        }
      }
    }

    console.log('✅ Video processing completed, publishing reel...');

    // Step 3: Publish Reel
    const publishResp = await axios.post(
      `https://graph.facebook.com/v18.0/${IG_USER_ID}/media_publish`,
      null,
      { 
        params: { 
          creation_id: containerId, 
          access_token: ACCESS_TOKEN 
        },
        timeout: 30000
      }
    );

    const postId = publishResp.data.id;
    console.log('🎉 Reel published successfully!');
    console.log('📱 Instagram Post ID:', postId);
    console.log('🔗 View at: https://www.instagram.com/p/' + postId);
    
    return postId;

  } catch (error) {
    console.error('❌ Error publishing reel:');
    
    if (error.response?.data) {
      console.error('API Error:', JSON.stringify(error.response.data, null, 2));
      
      // Handle specific API errors
      const apiError = error.response.data.error;
      if (apiError) {
        switch (apiError.code) {
          case 190:
            console.error('💡 Access token issue. Please refresh your token.');
            break;
          case 100:
            console.error('💡 Invalid parameters. Check your IG_USER_ID and video URL.');
            break;
          case 368:
            console.error('💡 Video format issue. Ensure your video meets Instagram requirements.');
            break;
          default:
            console.error('💡 Check the Meta for Developers documentation for error code:', apiError.code);
        }
      }
    } else {
      console.error('Network/Other Error:', error.message);
    }
    
    throw error;
  }
}

// Download video with better error handling
async function downloadVideo(url) {
  try {
    console.log('⬇️ Downloading video from:', url);
    
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 60000, // 1 minute timeout
      maxContentLength: 100 * 1024 * 1024, // 100MB max
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    
    console.log(`✅ Video downloaded (${(response.data.length / 1024 / 1024).toFixed(2)} MB)`);
    return response.data;
    
  } catch (error) {
    console.error('❌ Error downloading video:', error.message);
    
    if (error.code === 'ENOTFOUND') {
      console.error('💡 Network error. Check your internet connection.');
    } else if (error.response?.status === 403) {
      console.error('💡 Access denied. The video URL may have expired.');
    } else if (error.response?.status === 404) {
      console.error('💡 Video not found. Check if the URL is correct.');
    }
    
    throw error;
  }
}

// ===================== MAIN EXECUTION =====================
async function main() {
  try {
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
      console.log('\n📖 Usage:');
      console.log('  node uploadReelGCS.js <video_url> [caption]');
      console.log('\n📝 Examples:');
      console.log('  node uploadReelGCS.js https://example.com/video.mp4');
      console.log('  node uploadReelGCS.js https://example.com/video.mp4 "My awesome reel!"');
      console.log('');
      process.exit(1);
    }
    
    const tempVideoUrl = args[0];
    const caption = args[1] || 'Automated Reel Upload 🎬';

    // Validate video URL
    if (!isValidUrl(tempVideoUrl)) {
      console.error('❌ Invalid video URL provided:', tempVideoUrl);
      process.exit(1);
    }

    console.log('\n🚀 Starting automated reel upload process...');
    console.log('📹 Video URL:', tempVideoUrl);
    console.log('📝 Caption:', caption);
    console.log('');

    // Step A: Download video
    const videoBuffer = await downloadVideo(tempVideoUrl);
    
    // Step B: Upload to GCS
    const fileName = `reel-${Date.now()}-${Math.random().toString(36).substring(7)}.mp4`;
    const gcsUrl = await uploadToGCS(videoBuffer, fileName);
    
    // Step C: Publish Reel
    const postId = await publishReel(gcsUrl, caption);
    
    console.log('\n🎉 SUCCESS! Your reel has been uploaded to Instagram!');
    console.log(`📱 Post ID: ${postId}`);
    
  } catch (error) {
    console.error('\n💥 Process failed:', error.message);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Process interrupted. Exiting gracefully...');
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Promise Rejection:', reason);
  process.exit(1);
});

// Run the main function
if (require.main === module) {
  main();
}

module.exports = { uploadToGCS, publishReel, downloadVideo };