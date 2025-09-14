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
const crypto = require('crypto');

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

// X (Twitter) Configuration
const X_API_KEY = process.env.X_API_KEY || '';
const X_API_SECRET = process.env.X_API_SECRET || '';
const X_ACCESS_TOKEN = process.env.X_ACCESS_TOKEN || '';
const X_ACCESS_SECRET = process.env.X_ACCESS_SECRET || '';

// Vimeo Configuration
const VIMEO_ACCESS_TOKEN = process.env.VIMEO_ACCESS_TOKEN || '';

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

// Generate OAuth 1.0a signature for X (Twitter)
function generateXSignature(method, url, params, consumerSecret, tokenSecret) {
  const paramString = Object.keys(params)
    .sort()
    .map(key => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&');
  
  const signatureBaseString = `${method.toUpperCase()}&${encodeURIComponent(url)}&${encodeURIComponent(paramString)}`;
  const signingKey = `${encodeURIComponent(consumerSecret)}&${encodeURIComponent(tokenSecret || '')}`;
  
  return crypto.createHmac('sha1', signingKey).update(signatureBaseString).digest('base64');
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

  // Check X (Twitter) credentials
  try {
    if (X_API_KEY && X_API_SECRET && X_ACCESS_TOKEN && X_ACCESS_SECRET) {
      const oauth = {
        oauth_consumer_key: X_API_KEY,
        oauth_nonce: crypto.randomBytes(16).toString('hex'),
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
        oauth_token: X_ACCESS_TOKEN,
        oauth_version: '1.0'
      };

      const url = 'https://api.twitter.com/2/users/me';
      oauth.oauth_signature = generateXSignature('GET', url, oauth, X_API_SECRET, X_ACCESS_SECRET);

      const authHeader = Object.keys(oauth)
        .map(key => `${key}="${encodeURIComponent(oauth[key])}"`)
        .join(', ');

      await axios.get(url, {
        headers: { 'Authorization': `OAuth ${authHeader}` },
        timeout: 10000
      });
      results.x = true;
    } else {
      results.x = false;
    }
  } catch (error) {
    console.warn('X token validation failed:', error.response?.data || error.message);
    results.x = false;
  }

  // Check Vimeo token
  try {
    if (VIMEO_ACCESS_TOKEN) {
      await axios.get('https://api.vimeo.com/me', {
        headers: { 
          'Authorization': `Bearer ${VIMEO_ACCESS_TOKEN}`,
          'Accept': 'application/vnd.vimeo.*+json;version=3.4'
        },
        timeout: 10000
      });
      results.vimeo = true;
    } else {
      results.vimeo = false;
    }
  } catch (error) {
    console.warn('Vimeo token validation failed:', error.response?.data || error.message);
    results.vimeo = false;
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

// Upload to X (Twitter) with media upload
async function uploadToX(videoBuffer, caption) {
  console.log('🐦 Starting X upload...');
  
  try {
    // First, upload media to Twitter
    const formData = new FormData();
    formData.append('media', Buffer.from(videoBuffer), {
      filename: 'video.mp4',
      contentType: 'video/mp4'
    });

    const oauth = {
      oauth_consumer_key: X_API_KEY,
      oauth_nonce: crypto.randomBytes(16).toString('hex'),
      oauth_signature_method: 'HMAC-SHA1',
      oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
      oauth_token: X_ACCESS_TOKEN,
      oauth_version: '1.0'
    };

    const mediaUrl = 'https://upload.twitter.com/1.1/media/upload.json';
    oauth.oauth_signature = generateXSignature('POST', mediaUrl, oauth, X_API_SECRET, X_ACCESS_SECRET);

    const authHeader = Object.keys(oauth)
      .map(key => `${key}="${encodeURIComponent(oauth[key])}"`)
      .join(', ');

    const mediaResp = await axios.post(mediaUrl, formData, {
      headers: {
        ...formData.getHeaders(),
        'Authorization': `OAuth ${authHeader}`
      },
      timeout: 300000, // 5 minutes for large files
      maxContentLength: 500 * 1024 * 1024,
      maxBodyLength: 500 * 1024 * 1024
    });

    const mediaId = mediaResp.data.media_id_string;
    console.log('✅ X media uploaded:', mediaId);

    // Poll for media processing completion
    let status = 'pending';
    const startTime = Date.now();
    const maxWaitTime = 5 * 60 * 1000; // 5 minutes

    while (status === 'pending' || status === 'in_progress') {
      if (Date.now() - startTime > maxWaitTime) {
        throw new Error('X media processing timeout after 5 minutes');
      }

      await new Promise(resolve => setTimeout(resolve, 5000));

      const statusOauth = {
        oauth_consumer_key: X_API_KEY,
        oauth_nonce: crypto.randomBytes(16).toString('hex'),
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
        oauth_token: X_ACCESS_TOKEN,
        oauth_version: '1.0',
        command: 'STATUS',
        media_id: mediaId
      };

      const statusUrl = 'https://upload.twitter.com/1.1/media/upload.json';
      statusOauth.oauth_signature = generateXSignature('GET', statusUrl, statusOauth, X_API_SECRET, X_ACCESS_SECRET);

      const statusAuthHeader = Object.keys(statusOauth)
        .filter(key => key.startsWith('oauth_'))
        .map(key => `${key}="${encodeURIComponent(statusOauth[key])}"`)
        .join(', ');

      const statusResp = await axios.get(statusUrl, {
        params: { command: 'STATUS', media_id: mediaId },
        headers: { 'Authorization': `OAuth ${statusAuthHeader}` },
        timeout: 15000
      });

      status = statusResp.data.processing_info?.state || 'succeeded';
      console.log(`📊 X media processing status: ${status}`);

      if (status === 'failed') {
        throw new Error('X media processing failed');
      }
    }

    // Create tweet with media
    const tweetOauth = {
      oauth_consumer_key: X_API_KEY,
      oauth_nonce: crypto.randomBytes(16).toString('hex'),
      oauth_signature_method: 'HMAC-SHA1',
      oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
      oauth_token: X_ACCESS_TOKEN,
      oauth_version: '1.0'
    };

    const tweetUrl = 'https://api.twitter.com/2/tweets';
    tweetOauth.oauth_signature = generateXSignature('POST', tweetUrl, tweetOauth, X_API_SECRET, X_ACCESS_SECRET);

    const tweetAuthHeader = Object.keys(tweetOauth)
      .map(key => `${key}="${encodeURIComponent(tweetOauth[key])}"`)
      .join(', ');

    const tweetResp = await axios.post(tweetUrl, {
      text: caption,
      media: {
        media_ids: [mediaId]
      }
    }, {
      headers: {
        'Authorization': `OAuth ${tweetAuthHeader}`,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    });

    console.log('✅ X upload successful:', tweetResp.data.data.id);

    return {
      platform: 'X',
      postId: tweetResp.data.data.id,
      url: `https://twitter.com/i/status/${tweetResp.data.data.id}`
    };

  } catch (error) {
    console.error('X upload error:', error.response?.data || error.message);
    throw new Error(`X upload failed: ${error.response?.data?.error?.message || error.message}`);
  }
}

// Upload to Vimeo with progressive upload
async function uploadToVimeo(videoBuffer, title, description) {
  console.log('🎬 Starting Vimeo upload...');
  
  try {
    // Create video entry
    const createResp = await axios.post('https://api.vimeo.com/me/videos', {
      name: title || 'Automated Upload',
      description: description || 'Uploaded via API',
      privacy: {
        view: 'anybody',
        embed: 'public'
      },
      upload: {
        approach: 'post',
        size: videoBuffer.byteLength
      }
    }, {
      headers: {
        'Authorization': `Bearer ${VIMEO_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
        'Accept': 'application/vnd.vimeo.*+json;version=3.4'
      },
      timeout: 30000
    });

    const videoUri = createResp.data.uri;
    const uploadLink = createResp.data.upload.upload_link;
    
    console.log('✅ Vimeo video created:', videoUri);

    // Upload video file
    const uploadResp = await axios.post(uploadLink, videoBuffer, {
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': videoBuffer.byteLength
      },
      timeout: 600000, // 10 minutes for large files
      maxContentLength: 500 * 1024 * 1024,
      maxBodyLength: 500 * 1024 * 1024
    });

    console.log('✅ Vimeo video uploaded');

    // Poll for processing completion
    let status = 'uploading';
    const startTime = Date.now();
    const maxWaitTime = 10 * 60 * 1000; // 10 minutes
    let pollCount = 0;

    while (status !== 'available' && status !== 'error') {
      if (Date.now() - startTime > maxWaitTime) {
        throw new Error('Vimeo processing timeout after 10 minutes');
      }

      await new Promise(resolve => setTimeout(resolve, pollCount < 6 ? 10000 : 20000));
      pollCount++;

      const statusResp = await axios.get(`https://api.vimeo.com${videoUri}`, {
        headers: {
          'Authorization': `Bearer ${VIMEO_ACCESS_TOKEN}`,
          'Accept': 'application/vnd.vimeo.*+json;version=3.4'
        },
        timeout: 15000
      });

      status = statusResp.data.status;
      console.log(`📊 Vimeo processing status: ${status} (attempt ${pollCount})`);

      if (status === 'error') {
        throw new Error('Vimeo video processing failed');
      }
    }

    const videoId = videoUri.split('/').pop();
    const videoUrl = `https://vimeo.com/${videoId}`;

    return {
      platform: 'Vimeo',
      postId: videoId,
      url: videoUrl
    };

  } catch (error) {
    console.error('Vimeo upload error:', error.response?.data || error.message);
    throw new Error(`Vimeo upload failed: ${error.response?.data?.error || error.message}`);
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
      case 'x':
      case 'twitter':
        // Check X credentials
        if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_SECRET) {
          throw new Error('X (Twitter) credentials not configured');
        }
        result = await uploadToX(videoBuffer, caption);
        break;
      case 'vimeo':
        // Check Vimeo credentials
        if (!VIMEO_ACCESS_TOKEN) {
          throw new Error('Vimeo access token not configured');
        }
        result = await uploadToVimeo(videoBuffer, title || caption, caption);
        break;
      default:
        return res.status(400).json({ error: 'Unsupported platform' });
    }
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    res.json({
      success: true,
      ...result,
      duration,
      timestamp: new Date().toISOString()
    });
    } catch (error) {
    console.error(`❌ Upload to ${req.params.platform} failed:`, error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Upload to multiple platforms
app.post('/upload/multi', upload.single('video'), async (req, res) => {
  try {
    const { platforms, videoUrl, caption = 'Automated Upload 🎬', title } = req.body;

    // Validate platforms array
    if (!platforms || !Array.isArray(platforms) || platforms.length === 0) {
      return res.status(400).json({ error: 'platforms array is required' });
    }

    // Check if we have either a file upload or video URL
    if (!videoUrl && !req.file) {
      return res.status(400).json({ error: 'Either videoUrl or video file is required' });
    }

    const startTime = Date.now();
    const results = [];
    let videoBuffer;

    // Get video buffer
    if (req.file) {
      console.log(`📁 Using uploaded file for multi-platform upload (${(req.file.size / (1024 * 1024)).toFixed(2)}MB)`);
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

    // Upload to GCS once for Instagram if needed
    let gcsUrl;
    if (platforms.includes('instagram')) {
      const fileName = `multi-${Date.now()}-${Math.random().toString(36).substring(7)}.mp4`;
      gcsUrl = await uploadToGCS(videoBuffer, fileName);
    }

    // Upload to each platform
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
          case 'x':
          case 'twitter':
            if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_SECRET) {
              throw new Error('X (Twitter) credentials not configured');
            }
            result = await uploadToX(videoBuffer, caption);
            break;
          case 'vimeo':
            if (!VIMEO_ACCESS_TOKEN) {
              throw new Error('Vimeo access token not configured');
            }
            result = await uploadToVimeo(videoBuffer, title || caption, caption);
            break;
          default:
            throw new Error(`Unsupported platform: ${platform}`);
        }
        
        results.push({ ...result, success: true });
        console.log(`✅ Successfully uploaded to ${platform}`);
        
      } catch (error) {
        console.error(`❌ Failed to upload to ${platform}:`, error.message);
        results.push({
          platform: platform.charAt(0).toUpperCase() + platform.slice(1),
          success: false,
          error: error.message
        });
      }
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    const successCount = results.filter(r => r.success).length;

    res.json({
      success: successCount > 0,
      uploaded: successCount,
      total: platforms.length,
      results,
      duration,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Multi-platform upload failed:', error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Get supported platforms
app.get('/platforms', async (req, res) => {
  try {
    const tokenValidation = await validateTokens();
    
    const platforms = [
      {
        name: 'Instagram',
        id: 'instagram',
        available: tokenValidation.instagram,
        description: 'Upload as Instagram Reels'
      },
      {
        name: 'Facebook',
        id: 'facebook', 
        available: tokenValidation.facebook,
        description: 'Upload to Facebook Page'
      },
      {
        name: 'YouTube',
        id: 'youtube',
        available: tokenValidation.youtube,
        description: 'Upload to YouTube Channel'
      },
      {
        name: 'X (Twitter)',
        id: 'x',
        available: tokenValidation.x,
        description: 'Upload to X (Twitter)'
      },
      {
        name: 'Vimeo',
        id: 'vimeo',
        available: tokenValidation.vimeo,
        description: 'Upload to Vimeo'
      }
    ];

    res.json({
      platforms,
      availableCount: platforms.filter(p => p.available).length,
      totalCount: platforms.length
    });
    
  } catch (error) {
    res.status(500).json({
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Test video download endpoint
app.post('/test/download', async (req, res) => {
  try {
    const { videoUrl } = req.body;
    
    if (!videoUrl) {
      return res.status(400).json({ error: 'videoUrl is required' });
    }

    // Validate URL
    try {
      new URL(videoUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid video URL' });
    }

    const startTime = Date.now();
    const videoBuffer = await downloadVideo(videoUrl);
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    res.json({
      success: true,
      size: videoBuffer.byteLength,
      sizeFormatted: `${(videoBuffer.byteLength / (1024 * 1024)).toFixed(2)}MB`,
      duration,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Video download test failed:', error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// API documentation endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'Multi-Platform Social Media Upload Server',
    version: '1.0.0',
    description: 'Upload videos to Instagram, Facebook, YouTube, X (Twitter), and Vimeo',
    endpoints: {
      'GET /': 'API documentation',
      'GET /health': 'Health check and service status',
      'GET /platforms': 'List available platforms and their status',
      'POST /upload/:platform': 'Upload to single platform (instagram, facebook, youtube, x, vimeo)',
      'POST /upload/multi': 'Upload to multiple platforms',
      'POST /test/download': 'Test video download from URL'
    },
    usage: {
      singleUpload: {
        method: 'POST',
        url: '/upload/{platform}',
        body: {
          videoUrl: 'URL of video to upload (optional if file is provided)',
          caption: 'Caption for the post (optional)',
          title: 'Title for YouTube/Vimeo (optional)'
        },
        formData: {
          video: 'Video file (optional if videoUrl is provided)'
        }
      },
      multiUpload: {
        method: 'POST',
        url: '/upload/multi',
        body: {
          platforms: ['instagram', 'facebook', 'youtube'],
          videoUrl: 'URL of video to upload (optional if file is provided)',
          caption: 'Caption for the post (optional)',
          title: 'Title for YouTube/Vimeo (optional)'
        },
        formData: {
          video: 'Video file (optional if videoUrl is provided)'
        }
      }
    },
    supportedPlatforms: ['instagram', 'facebook', 'youtube', 'x', 'vimeo'],
    timestamp: new Date().toISOString()
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Multi-Platform Social Media Upload Server running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`🎬 Single upload: POST http://localhost:${PORT}/upload/:platform`);
  console.log(`📱 Multi upload: POST http://localhost:${PORT}/upload/multi`);
  console.log(`🔧 Platforms: GET http://localhost:${PORT}/platforms`);
});
