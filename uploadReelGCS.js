// server.js - Multi-Platform Social Media Upload Server

const express = require('express');
const axios = require('axios');
const { Storage } = require('@google-cloud/storage');
const { google } = require('googleapis');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const multer = require('multer');
const FormData = require('form-data');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB limit
  }
});

// ================= CONFIGURATION =================

// Instagram Configuration
const IG_USER_ID = process.env.IG_USER_ID || 'YOUR_INSTAGRAM_USER_ID';
const IG_ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN || 'YOUR_INSTAGRAM_ACCESS_TOKEN';

// Facebook Configuration  
const FB_PAGE_ID = process.env.FB_PAGE_ID || 'YOUR_FACEBOOK_PAGE_ID';
const FB_ACCESS_TOKEN = process.env.FB_ACCESS_TOKEN || IG_ACCESS_TOKEN; // Often the same token

// YouTube Configuration
const YT_CLIENT_ID = process.env.YT_CLIENT_ID || 'YOUR_YOUTUBE_CLIENT_ID';
const YT_CLIENT_SECRET = process.env.YT_CLIENT_SECRET || 'YOUR_YOUTUBE_CLIENT_SECRET';
const YT_REFRESH_TOKEN = process.env.YT_REFRESH_TOKEN || 'YOUR_YOUTUBE_REFRESH_TOKEN';

// GCS Configuration
const GCS_BUCKET_NAME = process.env.GCS_BUCKET_NAME || 'ai-video-uploads';

// Service account file paths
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

// Initialize Google Cloud Storage
let storage, bucket;
if (KEY_FILE) {
  storage = new Storage({ keyFilename: KEY_FILE });
  bucket = storage.bucket(GCS_BUCKET_NAME);
  console.log(`✅ Connected to GCS bucket: ${GCS_BUCKET_NAME}`);
} else {
  console.warn('⚠️ Service account file not found. GCS operations will fail.');
}

// Initialize YouTube API with better error handling
let youtube = null;
const oauth2Client = new google.auth.OAuth2(YT_CLIENT_ID, YT_CLIENT_SECRET);

async function initializeYouTubeAPI() {
  if (YT_REFRESH_TOKEN && YT_REFRESH_TOKEN !== 'YOUR_YT_REFRESH_TOKEN') {
    try {
      oauth2Client.setCredentials({ refresh_token: YT_REFRESH_TOKEN });
      
      // Test the credentials by refreshing the access token
      const { credentials } = await oauth2Client.refreshAccessToken();
      oauth2Client.setCredentials(credentials);
      
      youtube = google.youtube({ version: 'v3', auth: oauth2Client });
      console.log('✅ YouTube API initialized successfully');
      return true;
    } catch (error) {
      console.error('❌ YouTube API initialization failed:', error.message);
      return false;
    }
  } else {
    console.warn('⚠️ YouTube refresh token not configured');
    return false;
  }
}

// Initialize YouTube API on startup
initializeYouTubeAPI();

// ===================== UTILITY FUNCTIONS =====================

// Check if bucket has uniform bucket-level access enabled
async function checkBucketAccess() {
  try {
    const [metadata] = await bucket.getMetadata();
    const uniformBucketLevelAccess = metadata.uniformBucketLevelAccess;
    
    if (uniformBucketLevelAccess && uniformBucketLevelAccess.enabled) {
      return { uniformAccess: true, bucketPublic: metadata.publicAccessPrevention !== 'enforced' };
    }
    
    return { uniformAccess: false, bucketPublic: true };
  } catch (error) {
    console.warn('Error checking bucket access:', error.message);
    return { uniformAccess: false, bucketPublic: true };
  }
}

// Upload buffer to GCS with improved public access handling
async function uploadToGCS(fileBuffer, fileName) {
  if (!bucket) throw new Error('GCS not initialized');
  
  const accessInfo = await checkBucketAccess();
  const file = bucket.file(fileName);
  
  await file.save(fileBuffer, { 
    resumable: false, 
    metadata: {
      contentType: 'video/mp4',
      cacheControl: 'public, max-age=31536000',
    }
  });

  let publicUrl = `https://storage.googleapis.com/${GCS_BUCKET_NAME}/${fileName}`;

  if (accessInfo.uniformAccess) {
    // For uniform bucket-level access, generate a signed URL
    try {
      const [signedUrl] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
      });
      publicUrl = signedUrl;
      console.log('✅ Generated signed URL for uniform bucket');
    } catch (error) {
      console.error('Error generating signed URL:', error.message);
      throw error;
    }
  } else {
    // Try to make file public for legacy buckets
    try {
      await file.makePublic();
      console.log('✅ File made public');
    } catch (error) {
      console.warn('Could not make file public:', error.message);
      // Fall back to signed URL
      const [signedUrl] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });
      publicUrl = signedUrl;
    }
  }

  return publicUrl;
}

// Download video from URL with better error handling
async function downloadVideo(url) {
  try {
    console.log(`📥 Downloading video from: ${url}`);
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 120000, // 2 minutes
      maxContentLength: 500 * 1024 * 1024, // 500MB max
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    
    console.log(`✅ Downloaded ${(response.data.byteLength / (1024 * 1024)).toFixed(2)}MB`);
    return response.data;
  } catch (error) {
    console.error('❌ Video download failed:', error.message);
    throw new Error(`Failed to download video: ${error.message}`);
  }
}

// Validate access tokens
async function validateTokens() {
  const results = {};

  // Check Instagram token
  try {
    await axios.get(`https://graph.facebook.com/v19.0/me`, {
      params: { access_token: IG_ACCESS_TOKEN },
      timeout: 10000
    });
    results.instagram = true;
  } catch (error) {
    console.warn('Instagram token validation failed:', error.response?.data || error.message);
    results.instagram = false;
  }

  // Check Facebook token
  try {
    await axios.get(`https://graph.facebook.com/v19.0/${FB_PAGE_ID}`, {
      params: { 
        access_token: FB_ACCESS_TOKEN,
        fields: 'id,name'
      },
      timeout: 10000
    });
    results.facebook = true;
  } catch (error) {
    console.warn('Facebook token validation failed:', error.response?.data || error.message);
    results.facebook = false;
  }

  // Check YouTube token
  try {
    if (youtube) {
      await youtube.channels.list({ part: 'id', mine: true });
      results.youtube = true;
    } else {
      results.youtube = false;
    }
  } catch (error) {
    console.warn('YouTube token validation failed:', error.message);
    results.youtube = false;
  }

  return results;
}

// ===================== PLATFORM UPLOAD FUNCTIONS =====================

// Upload to Instagram with improved error handling
async function uploadToInstagram(videoUrl, caption) {
  console.log('📱 Starting Instagram upload...');
  
  try {
    // Create media container
    const createResp = await axios.post(
      `https://graph.facebook.com/v19.0/${IG_USER_ID}/media`,
      null,
      {
        params: {
          media_type: 'REELS',
          video_url: videoUrl,
          caption,
          share_to_feed: true,
          access_token: IG_ACCESS_TOKEN,
        },
        timeout: 30000,
      }
    );

    const containerId = createResp.data.id;
    console.log('✅ Instagram container created:', containerId);

    // Poll for completion with better timeout handling
    let status = 'IN_PROGRESS';
    const startTime = Date.now();
    const maxWaitTime = 10 * 60 * 1000; // 10 minutes
    let pollCount = 0;

    while (status !== 'FINISHED' && status !== 'ERROR') {
      if (Date.now() - startTime > maxWaitTime) {
        throw new Error('Instagram processing timeout after 10 minutes');
      }

      await new Promise(resolve => setTimeout(resolve, pollCount < 6 ? 5000 : 10000));
      pollCount++;

      try {
        const statusResp = await axios.get(
          `https://graph.facebook.com/v19.0/${containerId}`,
          { 
            params: { fields: 'status_code,status', access_token: IG_ACCESS_TOKEN },
            timeout: 15000
          }
        );
        
        status = statusResp.data.status_code;
        console.log(`📊 Instagram processing status: ${status} (attempt ${pollCount})`);
        
        if (status === 'ERROR') {
          throw new Error('Instagram video processing failed');
        }
      } catch (error) {
        if (error.response?.status === 400) {
          console.log('🔄 Status check failed, retrying...');
          continue;
        }
        throw error;
      }
    }

    // Publish the reel
    const publishResp = await axios.post(
      `https://graph.facebook.com/v19.0/${IG_USER_ID}/media_publish`,
      null,
      { 
        params: { creation_id: containerId, access_token: IG_ACCESS_TOKEN },
        timeout: 30000
      }
    );

    return {
      platform: 'Instagram',
      postId: publishResp.data.id,
      url: `https://www.instagram.com/p/${publishResp.data.id}`
    };

  } catch (error) {
    console.error('Instagram upload error:', error.response?.data || error.message);
    throw new Error(`Instagram upload failed: ${error.response?.data?.error?.message || error.message}`);
  }
}

// Upload to Facebook with improved implementation
async function uploadToFacebook(videoBuffer, caption) {
  console.log('📘 Starting Facebook upload...');
  
  try {
    // Upload video directly using multipart form
    const formData = new FormData();
    formData.append('source', Buffer.from(videoBuffer), {
      filename: 'video.mp4',
      contentType: 'video/mp4'
    });
    formData.append('description', caption);
    formData.append('published', 'true');
    formData.append('access_token', FB_ACCESS_TOKEN);

    const uploadResp = await axios.post(
      `https://graph.facebook.com/v19.0/${FB_PAGE_ID}/videos`,
      formData,
      {
        headers: {
          ...formData.getHeaders(),
          'Content-Type': 'multipart/form-data'
        },
        timeout: 300000, // 5 minutes for large files
        maxContentLength: 500 * 1024 * 1024,
        maxBodyLength: 500 * 1024 * 1024
      }
    );

    console.log('✅ Facebook upload successful:', uploadResp.data.id);

    return {
      platform: 'Facebook',
      postId: uploadResp.data.id,
      url: `https://www.facebook.com/${FB_PAGE_ID}/videos/${uploadResp.data.id}`
    };

  } catch (error) {
    console.error('Facebook upload error:', error.response?.data || error.message);
    throw new Error(`Facebook upload failed: ${error.response?.data?.error?.message || error.message}`);
  }
}

// Upload to YouTube with better token refresh
async function uploadToYouTube(videoBuffer, title, description) {
  console.log('📺 Starting YouTube upload...');
  
  try {
    if (!youtube) {
      const initialized = await initializeYouTubeAPI();
      if (!initialized) {
        throw new Error('YouTube API not properly initialized');
      }
    }

    // Refresh access token before upload
    try {
      const { credentials } = await oauth2Client.refreshAccessToken();
      oauth2Client.setCredentials(credentials);
    } catch (error) {
      console.error('Token refresh error:', error.message);
      throw new Error('YouTube token refresh failed - please check your refresh token');
    }

    const response = await youtube.videos.insert({
      part: 'snippet,status',
      requestBody: {
        snippet: {
          title: title || 'Automated Upload',
          description: description || 'Uploaded via API',
          tags: ['automated', 'upload', 'api'],
          categoryId: '22', // People & Blogs
        },
        status: {
          privacyStatus: 'public',
          selfDeclaredMadeForKids: false,
        },
      },
      media: {
        body: require('stream').Readable.from(videoBuffer),
      },
    });

    console.log('✅ YouTube upload successful:', response.data.id);

    return {
      platform: 'YouTube',
      postId: response.data.id,
      url: `https://www.youtube.com/watch?v=${response.data.id}`
    };

  } catch (error) {
    console.error('YouTube upload error:', error.message);
    throw new Error(`YouTube upload failed: ${error.message}`);
  }
}

// ===================== API ROUTES =====================

// Health check with detailed status
app.get('/health', async (req, res) => {
  try {
    const tokenValidation = await validateTokens();
    
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      services: {
        gcs: {
          connected: !!bucket,
          bucket: GCS_BUCKET_NAME
        },
        tokens: tokenValidation,
        youtube: {
          initialized: !!youtube,
          clientConfigured: !!YT_CLIENT_ID && YT_CLIENT_ID !== 'YOUR_YT_CLIENT_ID'
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Upload to single platform
app.post('/upload/:platform', upload.single('video'), async (req, res) => {
  try {
    const { platform } = req.params;
    const { videoUrl, caption = 'Automated Upload 🎬', title } = req.body;

    // Check if we have either a file upload or video URL
    if (!videoUrl && !req.file) {
      return res.status(400).json({ error: 'Either videoUrl or video file is required' });
    }

    const startTime = Date.now();
    let result;
    let videoBuffer;

    // Get video buffer
    if (req.file) {
      console.log(`📁 Using uploaded file (${(req.file.size / (1024 * 1024)).toFixed(2)}MB)`);
      videoBuffer = req.file.buffer;
    } else {
      // Validate URL
      try {
        new URL(videoUrl);
      } catch {
        return res.status(400).json({ error: 'Invalid video URL' });
      }
      videoBuffer = await downloadVideo(videoUrl);
    }

    // Upload to GCS for Instagram (required for reels)
    let gcsUrl;
    if (platform === 'instagram') {
      const fileName = `${platform}-${Date.now()}-${Math.random().toString(36).substring(7)}.mp4`;
      gcsUrl = await uploadToGCS(videoBuffer, fileName);
    }

    // Upload to specific platform
    switch (platform.toLowerCase()) {
      case 'instagram':
        result = await uploadToInstagram(gcsUrl, caption);
        break;
      case 'facebook':
        result = await uploadToFacebook(videoBuffer, caption);
        break;
      case 'youtube':
        result = await uploadToYouTube(videoBuffer, title || caption, caption);
        break;
      default:
        return res.status(400).json({ error: 'Unsupported platform. Use: instagram, facebook, youtube' });
    }

    const processingTime = Date.now() - startTime;

    res.json({
      success: true,
      ...result,
      processingTime: `${processingTime}ms`,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error(`❌ ${req.params.platform} upload error:`, error.message);
    
    res.status(500).json({
      error: error.message,
      platform: req.params.platform,
      timestamp: new Date().toISOString()
    });
  }
});

// Upload to all platforms
app.post('/upload-all', upload.single('video'), async (req, res) => {
  try {
    const { 
      videoUrl, 
      caption = 'Automated Upload 🎬', 
      title,
      platforms = ['instagram', 'facebook', 'youtube'] 
    } = req.body;

    // Check if we have either a file upload or video URL
    if (!videoUrl && !req.file) {
      return res.status(400).json({ error: 'Either videoUrl or video file is required' });
    }

    const startTime = Date.now();
    const results = [];
    const errors = [];
    let videoBuffer;

    console.log(`🚀 Starting multi-platform upload to: ${platforms.join(', ')}`);
    
    // Get video buffer
    if (req.file) {
      console.log(`📁 Using uploaded file (${(req.file.size / (1024 * 1024)).toFixed(2)}MB)`);
      videoBuffer = req.file.buffer;
    } else {
      // Validate URL
      try {
        new URL(videoUrl);
      } catch {
        return res.status(400).json({ error: 'Invalid video URL' });
      }
      videoBuffer = await downloadVideo(videoUrl);
    }
    
    // Upload to GCS once (for Instagram)
    let gcsUrl;
    if (platforms.includes('instagram')) {
      const fileName = `multi-${Date.now()}-${Math.random().toString(36).substring(7)}.mp4`;
      gcsUrl = await uploadToGCS(videoBuffer, fileName);
    }

    // Upload to each platform sequentially to avoid rate limits
    for (const platform of platforms) {
      try {
        let result;
        
        switch (platform.toLowerCase()) {
          case 'instagram':
            result = await uploadToInstagram(gcsUrl, caption);
            break;
          case 'facebook':
            result = await uploadToFacebook(videoBuffer, caption);
            break;
          case 'youtube':
            result = await uploadToYouTube(videoBuffer, title || caption, caption);
            break;
          default:
            throw new Error(`Unsupported platform: ${platform}`);
        }
        
        results.push(result);
        console.log(`✅ ${platform} upload successful`);
        
        // Add delay between uploads to avoid rate limits
        if (platforms.indexOf(platform) < platforms.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        
      } catch (error) {
        console.error(`❌ ${platform} upload failed:`, error.message);
        errors.push({
          platform,
          error: error.message
        });
      }
    }

    const processingTime = Date.now() - startTime;

    res.json({
      success: results.length > 0,
      results,
      errors: errors.length > 0 ? errors : undefined,
      summary: {
        successful: results.length,
        failed: errors.length,
        total: platforms.length
      },
      processingTime: `${processingTime}ms`,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Multi-platform upload error:', error.message);
    
    res.status(500).json({
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Get configuration status
app.get('/config', (req, res) => {
  res.json({
    instagram: {
      userId: IG_USER_ID ? '✅ Set' : '❌ Missing',
      token: IG_ACCESS_TOKEN && IG_ACCESS_TOKEN.length > 50 ? '✅ Set' : '❌ Missing'
    },
    facebook: {
      pageId: FB_PAGE_ID && FB_PAGE_ID !== 'YOUR_FB_PAGE_ID' ? '✅ Set' : '❌ Missing',
      token: FB_ACCESS_TOKEN && FB_ACCESS_TOKEN.length > 50 ? '✅ Set' : '❌ Missing'
    },
    youtube: {
      clientId: YT_CLIENT_ID && YT_CLIENT_ID !== 'YOUR_YT_CLIENT_ID' ? '✅ Set' : '❌ Missing',
      clientSecret: YT_CLIENT_SECRET && YT_CLIENT_SECRET !== 'YOUR_YT_CLIENT_SECRET' ? '✅ Set' : '❌ Missing',
      refreshToken: YT_REFRESH_TOKEN && YT_REFRESH_TOKEN !== 'YOUR_YT_REFRESH_TOKEN' ? '✅ Set' : '❌ Missing',
      initialized: !!youtube ? '✅ Ready' : '❌ Not initialized'
    },
    gcs: {
      keyFile: KEY_FILE ? '✅ Found' : '❌ Missing',
      bucket: !!bucket ? '✅ Connected' : '❌ Not connected'
    }
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: '🎬 Multi-Platform Social Media Upload Service',
    version: '2.0.0',
    endpoints: {
      'GET /health': 'Check service health',
      'GET /config': 'Check configuration',
      'POST /upload/instagram': 'Upload to Instagram only',
      'POST /upload/facebook': 'Upload to Facebook only', 
      'POST /upload/youtube': 'Upload to YouTube only',
      'POST /upload-all': 'Upload to all platforms'
    },
    supportedFormats: ['URL upload', 'File upload (multipart/form-data)'],
    examples: {
      singlePlatform: {
        method: 'POST',
        url: '/upload/instagram',
        body: {
          videoUrl: 'https://example.com/video.mp4',
          caption: 'My awesome video! #hashtag'
        }
      },
      multiPlatform: {
        method: 'POST', 
        url: '/upload-all',
        body: {
          videoUrl: 'https://example.com/video.mp4',
          caption: 'My awesome video! #hashtag',
          title: 'Video Title (for YouTube)',
          platforms: ['instagram', 'facebook', 'youtube']
        }
      },
      fileUpload: {
        method: 'POST',
        url: '/upload/youtube',
        contentType: 'multipart/form-data',
        fields: {
          video: '[video file]',
          caption: 'My awesome video!',
          title: 'Video Title'
        }
      }
    }
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error);
  res.status(500).json({
    error: 'Internal server error',
    message: error.message,
    timestamp: new Date().toISOString()
  });
});

// ===================== SERVER STARTUP =====================

app.listen(PORT, () => {
  console.log('\n🚀 Multi-Platform Social Media Upload Server Started!');
  console.log(`📡 Server running on port ${PORT}`);
  console.log(`🌐 Local URL: http://localhost:${PORT}`);
  console.log('\n📋 Available endpoints:');
  console.log(`   GET  http://localhost:${PORT}/health`);
  console.log(`   GET  http://localhost:${PORT}/config`);
  console.log(`   POST http://localhost:${PORT}/upload/instagram`);
  console.log(`   POST http://localhost:${PORT}/upload/facebook`);
  console.log(`   POST http://localhost:${PORT}/upload/youtube`);
  console.log(`   POST http://localhost:${PORT}/upload-all`);
  console.log('\n💡 Ready for ngrok tunnel!');
  console.log('   Run: ngrok http 3000\n');
  
  // Run initial health check
  setTimeout(async () => {
    try {
      const tokens = await validateTokens();
      console.log('🔍 Token validation results:', tokens);
    } catch (error) {
      console.error('❌ Initial token validation failed:', error.message);
    }
  }, 1000);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Shutting down server gracefully...');
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

module.exports = app;