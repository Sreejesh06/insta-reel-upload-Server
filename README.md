# 🎬 Multi-Platform Social Media Upload Server

A powerful Node.js server that automatically uploads videos to multiple social media platforms simultaneously. Upload once, post everywhere!

## 🌟 Supported Platforms

- **Instagram** - Upload as Reels
- **Facebook** - Upload to Pages
- **YouTube** - Upload to Channels
- **X (Twitter)** - Upload with media
- **Vimeo** - Upload with privacy settings

## ✨ Features

- 🚀 **Multi-platform uploads** - Upload to multiple platforms with a single API call
- 📁 **Flexible input** - Accept video files or URLs
- ☁️ **Cloud storage** - Integrated Google Cloud Storage for video hosting
- 🔐 **Secure authentication** - OAuth 2.0 and API key management
- 📊 **Health monitoring** - Real-time platform status checking
- 🎯 **Error handling** - Comprehensive error reporting and retry logic
- 📝 **Detailed logging** - Track upload progress and performance
- 🔄 **Auto-retry** - Automatic retries for failed uploads

## 🛠️ Installation

### Prerequisites

- Node.js 16+ 
- Google Cloud Platform account
- Social media platform API credentials

### Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/Sreejesh06/insta-reel-upload-Server.git
   cd insta-reel-upload-Server
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure credentials** (see [Configuration](#-configuration) section)

4. **Start the server**
   ```bash
   npm start
   # or for development
   npm run dev
   ```

## ⚙️ Configuration

### Environment Variables

Create a `.env` file or set these environment variables:

```bash
# Server Configuration
PORT=3000

# Instagram/Facebook Configuration
IG_USER_ID=your_instagram_user_id
IG_ACCESS_TOKEN=your_instagram_access_token
FB_PAGE_ID=your_facebook_page_id
FB_ACCESS_TOKEN=your_facebook_access_token

# YouTube Configuration
YT_CLIENT_ID=your_youtube_client_id
YT_CLIENT_SECRET=your_youtube_client_secret
YT_REFRESH_TOKEN=your_youtube_refresh_token

# X (Twitter) Configuration
X_API_KEY=your_x_api_key
X_API_SECRET=your_x_api_secret
X_ACCESS_TOKEN=your_x_access_token
X_ACCESS_SECRET=your_x_access_secret

# Vimeo Configuration
VIMEO_ACCESS_TOKEN=your_vimeo_access_token

# Google Cloud Storage
GCS_BUCKET_NAME=your_gcs_bucket_name
```

### Service Account Setup

1. **Google Cloud Storage**: Place your `service_acc.json` file in the project root
2. **Platform APIs**: Follow the setup guides for each platform

## 📚 API Documentation

### Base URL
```
http://localhost:3000
```

### Endpoints

#### 🏠 Welcome & Documentation
```http
GET /
```
Returns API documentation and usage examples.

#### 🔍 Health Check
```http
GET /health
```
Returns server status and platform availability.

#### 📱 List Platforms
```http
GET /platforms
```
Returns all supported platforms and their configuration status.

#### 🎬 Single Platform Upload
```http
POST /upload/{platform}
```

**Platforms**: `instagram`, `facebook`, `youtube`, `x`, `vimeo`

**Body (JSON)**:
```json
{
  "videoUrl": "https://example.com/video.mp4",
  "caption": "Your video caption",
  "title": "Video title (for YouTube/Vimeo)"
}
```

**Or with file upload (multipart/form-data)**:
```
video: [video file]
caption: "Your video caption"
title: "Video title"
```

#### 🚀 Multi-Platform Upload
```http
POST /upload/multi
```

**Body (JSON)**:
```json
{
  "platforms": ["instagram", "facebook", "youtube"],
  "videoUrl": "https://example.com/video.mp4",
  "caption": "Posted everywhere! 🎬",
  "title": "My Awesome Video"
}
```

#### 🧪 Test Video Download
```http
POST /test/download
```

**Body**:
```json
{
  "videoUrl": "https://example.com/video.mp4"
}
```

## 🔧 Usage Examples

### Using cURL

#### Single Platform Upload
```bash
# Upload to Instagram with file
curl -X POST http://localhost:3000/upload/instagram \
  -F "video=@my-video.mp4" \
  -F "caption=Check out my new reel! 🎬"

# Upload to YouTube with URL
curl -X POST http://localhost:3000/upload/youtube \
  -H "Content-Type: application/json" \
  -d '{
    "videoUrl": "https://example.com/video.mp4",
    "title": "My Amazing Video",
    "caption": "This is an awesome video description!"
  }'
```

#### Multi-Platform Upload
```bash
curl -X POST http://localhost:3000/upload/multi \
  -F "video=@my-video.mp4" \
  -F 'platforms=["instagram","facebook","youtube"]' \
  -F "caption=Posted everywhere! 🚀" \
  -F "title=My Viral Video"
```

### Using JavaScript/Node.js

```javascript
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

// Single platform upload
async function uploadToInstagram() {
  const formData = new FormData();
  formData.append('video', fs.createReadStream('video.mp4'));
  formData.append('caption', 'My awesome reel! 🎬');

  const response = await axios.post(
    'http://localhost:3000/upload/instagram',
    formData,
    { headers: formData.getHeaders() }
  );
  
  console.log(response.data);
}

// Multi-platform upload
async function uploadToMultiplePlatforms() {
  const response = await axios.post(
    'http://localhost:3000/upload/multi',
    {
      platforms: ['instagram', 'facebook', 'youtube'],
      videoUrl: 'https://example.com/video.mp4',
      caption: 'Posted everywhere! 🚀',
      title: 'My Viral Video'
    }
  );
  
  console.log(response.data);
}
```

### Using Python

```python
import requests

# Single platform upload
def upload_to_youtube():
    with open('video.mp4', 'rb') as video_file:
        files = {'video': video_file}
        data = {
            'caption': 'My amazing video!',
            'title': 'Epic Video Title'
        }
        
        response = requests.post(
            'http://localhost:3000/upload/youtube',
            files=files,
            data=data
        )
        
        print(response.json())

# Multi-platform upload
def upload_to_all_platforms():
    payload = {
        'platforms': ['instagram', 'facebook', 'youtube'],
        'videoUrl': 'https://example.com/video.mp4',
        'caption': 'Posted everywhere! 🚀',
        'title': 'My Viral Video'
    }
    
    response = requests.post(
        'http://localhost:3000/upload/multi',
        json=payload
    )
    
    print(response.json())
```

## 📋 Response Format

### Successful Single Upload
```json
{
  "success": true,
  "platform": "Instagram",
  "postId": "123456789",
  "url": "https://www.instagram.com/p/123456789",
  "duration": "45.32",
  "timestamp": "2025-09-14T10:30:00.000Z"
}
```

### Successful Multi Upload
```json
{
  "success": true,
  "uploaded": 2,
  "total": 3,
  "results": [
    {
      "platform": "Instagram",
      "postId": "123456789",
      "url": "https://www.instagram.com/p/123456789",
      "success": true
    },
    {
      "platform": "Facebook",
      "postId": "987654321",
      "url": "https://www.facebook.com/page/videos/987654321",
      "success": true
    },
    {
      "platform": "YouTube",
      "success": false,
      "error": "YouTube token expired"
    }
  ],
  "duration": "78.45",
  "timestamp": "2025-09-14T10:30:00.000Z"
}
```

## 🔒 Platform Setup Guides

### Instagram & Facebook

1. Create a Facebook App at [developers.facebook.com](https://developers.facebook.com)
2. Add Instagram Basic Display and Facebook API products
3. Get your User ID and Page ID
4. Generate access tokens with required permissions
5. Set up webhooks for long-lived tokens

**Required Permissions**:
- `instagram_basic`
- `instagram_content_publish` 
- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`

### YouTube

1. Create a project in [Google Cloud Console](https://console.cloud.google.com)
2. Enable YouTube Data API v3
3. Create OAuth 2.0 credentials
4. Get refresh token using OAuth flow
5. Add your redirect URI to authorized redirects

**Required Scopes**:
- `https://www.googleapis.com/auth/youtube.upload`
- `https://www.googleapis.com/auth/youtube`

### X (Twitter)

1. Apply for developer account at [developer.twitter.com](https://developer.twitter.com)
2. Create a new app in your dashboard
3. Generate API keys and access tokens
4. Enable OAuth 1.0a authentication
5. Set appropriate permissions for media uploads

**Required Permissions**:
- Read and Write access
- Media upload capability

### Vimeo

1. Create account at [vimeo.com](https://vimeo.com)
2. Go to [developer.vimeo.com](https://developer.vimeo.com)
3. Create a new app
4. Generate access token
5. Set upload and public privacy permissions

**Required Scopes**:
- `public`
- `private`
- `upload`
- `edit`

### Google Cloud Storage

1. Create project in [Google Cloud Console](https://console.cloud.google.com)
2. Enable Cloud Storage API
3. Create a storage bucket
4. Create service account with Storage Admin role
5. Download service account JSON file as `service_acc.json`

## 🚨 Error Handling

The server provides detailed error messages for common issues:

- **Invalid credentials**: Check your API keys and tokens
- **Upload failures**: Network issues or platform-specific limits
- **File size limits**: Most platforms have size restrictions
- **Rate limiting**: Built-in retry logic with backoff
- **Token expiration**: Automatic refresh for supported platforms

## 📊 Monitoring & Logging

### Health Check Response
```json
{
  "status": "ok",
  "timestamp": "2025-09-14T10:30:00.000Z",
  "services": {
    "gcs": {
      "connected": true,
      "bucket": "your-bucket-name"
    },
    "tokens": {
      "instagram": true,
      "facebook": true,
      "youtube": true,
      "x": false,
      "vimeo": true
    },
    "youtube": {
      "initialized": true,
      "clientConfigured": true
    }
  }
}
```

### Log Levels

- ✅ **Success**: Successful uploads and operations
- ⚠️ **Warning**: Non-critical issues (token refresh, etc.)
- ❌ **Error**: Failed operations with detailed messages
- 📊 **Info**: Status updates and progress tracking

## 🔧 Development

### Running in Development Mode
```bash
npm run dev
```

### Project Structure
```
├── omnireel.js          # Main server file
├── server.js            # Alternative entry point
├── uploadReelGCS.js     # GCS upload utilities
├── package.json         # Dependencies and scripts
├── service_acc.json     # Google Cloud service account
└── README.md           # This file
```

### Key Dependencies

- **express**: Web server framework
- **axios**: HTTP client for API calls
- **multer**: File upload handling
- **@google-cloud/storage**: Google Cloud Storage SDK
- **googleapis**: Google APIs (YouTube)
- **form-data**: Multipart form data handling
- **cors**: Cross-origin resource sharing

## 🤝 Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

If you encounter any issues:

1. Check the [health endpoint](#-health-check) for service status
2. Verify your API credentials and permissions
3. Review the server logs for detailed error messages
4. Test individual platforms before multi-platform uploads
5. Open an issue on GitHub with detailed error information

## 🙏 Acknowledgments

- Meta (Facebook/Instagram) Graph API
- Google YouTube Data API v3
- X (Twitter) API v2
- Vimeo API v3.4
- Google Cloud Storage

---

Made with ❤️ by [Sreejesh](https://github.com/Sreejesh06)

**⭐ If this project helped you, please give it a star!**
