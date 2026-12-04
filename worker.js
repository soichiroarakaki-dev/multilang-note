/**
 * Cloudflare Worker - multitransnotes
 * Translation + TTS + Image Analysis API
 *
 * Endpoints:
 * - GET /status
 * - POST /translate
 * - POST / (TTS)
 * - POST /analyze (Image/Video Analysis)
 */

// ============================================================================
// Language Configuration
// ============================================================================

const LANGUAGES = {
  'zh-TW': {
    translationCode: 'zh-TW',
    ttsCode: 'cmn-TW',
    ttsVoices: ['cmn-TW-Wavenet-A', 'cmn-TW-Wavenet-B', 'cmn-TW-Wavenet-C'],
    displayName: '台湾華語'
  },
  'en': {
    translationCode: 'en',
    ttsCode: 'en-US',
    ttsVoices: ['en-US-Wavenet-D', 'en-US-Wavenet-C', 'en-US-Wavenet-B'],
    displayName: 'English'
  },
  'vi': {
    translationCode: 'vi',
    ttsCode: 'vi-VN',
    ttsVoices: ['vi-VN-Wavenet-A', 'vi-VN-Standard-A'],
    displayName: 'Tiếng Việt'
  },
  'my': {
    translationCode: 'my',
    ttsCode: 'my-MM',
    ttsVoices: ['my-MM-Standard-A'],
    displayName: ' Myanmar'
  }
};

// ============================================================================
// Gemini Vision API Prompts (Language-specific)
// ============================================================================

const GEMINI_PROMPTS = {
  'ja': `画像を分析して、以下の情報をJSON形式で返してください。

店舗・商品に関する情報が含まれている場合は、その情報を日本語で抽出してください。
看板、メニュー、パッケージ、店構えなど、視覚的な情報から判断します。

以下のJSON形式で返す（キーは英語、値は日本語）:
{
  "shopName": "店舗/商品の名前（わからない場合は'不明'）",
  "category": "店舗のカテゴリー（例：飲食店、雑貨店、カフェ）",
  "features": ["特徴1", "特徴2", "特徴3"],
  "recommendation": "おすすめポイント・特徴的な情報"
}

JSONのみを返し、他の説明は不要です。`,

  'en': `Analyze this image and extract information in JSON format.

Identify shop names, products, menus, signage, or other business-related information.
Provide the response in English.

Return JSON only in this format (keys in English, values in English):
{
  "shopName": "Store/Product name (or 'Unknown' if not identifiable)",
  "category": "Shop category (e.g. Restaurant, Cafe, Retail)",
  "features": ["Feature 1", "Feature 2", "Feature 3"],
  "recommendation": "Notable points or distinctive information"
}

Return JSON only, no additional explanation.`,

  'vi': `Phân tích hình ảnh này và trích xuất thông tin dưới dạng JSON.

Xác định tên cửa hàng, sản phẩm, thực đơn, biển hiệu hoặc các thông tin liên quan đến kinh doanh khác.
Cung cấp phản hồi bằng tiếng Việt.

Trả về JSON theo định dạng này (khóa bằng tiếng Anh, giá trị bằng tiếng Việt):
{
  "shopName": "Tên cửa hàng/Sản phẩm (hoặc 'Không xác định' nếu không thể xác định)",
  "category": "Loại cửa hàng (ví dụ: Nhà hàng, Quán cà phê, Cửa hàng bán lẻ)",
  "features": ["Đặc điểm 1", "Đặc điểm 2", "Đặc điểm 3"],
  "recommendation": "Các điểm đáng chú ý hoặc thông tin nổi bật"
}

Chỉ trả về JSON, không có giải thích thêm.`,

  'my': `ဤပုံတွင်ရှိသောအချက်အလက်ကိုခွဲခြမ်းစိတ်ဖြာပြီး JSON ပုံစံဖြင့်ထုတ်ယူပါ။

ဆိုင်၏နာမည်၊ ထုတ်ကုန်များ၊ စာရင်း၊ သင်္ကေတများ သို့မဟုတ်အခြားလုပ်ငန်းဆိုင်ရာအချက်အလက်များကိုခွဲခြားသတ်မှတ်ပါ။
ပြန်လည်ပေးအပ်မှုကိုမြန်မာ ဘာသာဖြင့်ပေးပါ။

ဤပုံစံဖြင့် JSON ကိုသာပြန်ပို့ပါ (သော့များသည်အင်္ဂလိပ်၊ တန်ဖိုးများမြန်မာ):
{
  "shopName": "ဆိုင်/ထုတ်ကုန်၏နာမည် (သို့မဟုတ်ခွဲခြားသတ်မှတ်၍မရပါကမသိ)",
  "category": "ဆိုင်အမျိုးအစား (ဥပမာ: စားသောက်ဆိုင်၊ ကော်ဖီဆိုင်၊ လက်လီဆိုင်)",
  "features": ["ရည်ညွှန်း 1", "ရည်ညွှန်း 2", "ရည်ညွှန်း 3"],
  "recommendation": "သတ်မှတ်ဆိုင်ရာအချက်များ သို့မဟုတ်ထူးခြားသောအချက်အလက်များ"
}

JSON သာပြန်ပို့ပါ။ အခြားအရာမျိုးမပါ။`
};

// ============================================================================
// Fixed Translation Table for zh-TW
// ============================================================================

const FIXED_TRANSLATIONS_ZH_TW = {
  // Add pre-defined translations here as needed
  // Example: "hello": "你好"
};

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Validate Base64 image size (max 10MB)
 */
function validateBase64Size(base64Str) {
  // Remove data URI prefix if present
  const cleanBase64 = base64Str.replace(/^data:[^;]+;base64,/, '');

  // Calculate size: Base64 is ~1.33x the binary size
  const binarySize = (cleanBase64.length * 3) / 4;
  const maxSize = 10 * 1024 * 1024; // 10MB

  return {
    isValid: binarySize <= maxSize,
    size: binarySize,
    maxSize: maxSize
  };
}

/**
 * Validate language code
 */
function validateLanguageCode(lang) {
  return lang && LANGUAGES[lang] ? true : false;
}

/**
 * Error response helper
 */
function errorResponse(error, code = 'UNKNOWN_ERROR', status = 400) {
  return new Response(
    JSON.stringify({ status: 'error', error, code }),
    {
      status,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}

/**
 * Success response helper
 */
function successResponse(data, status = 200) {
  return new Response(
    JSON.stringify({ status: 'success', ...data }),
    {
      status,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}

/**
 * CORS headers
 */
function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
}

// ============================================================================
// Gemini Vision API - Image Analysis
// ============================================================================

async function analyzeImageWithGemini(base64Image, targetLang) {
  if (!validateLanguageCode(targetLang)) {
    throw { message: '無効な言語コード', code: 'INVALID_LANGUAGE' };
  }

  // For image analysis, always use Japanese as the intermediate language
  const analysisLang = 'ja';
  const prompt = GEMINI_PROMPTS[analysisLang];

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: base64Image.replace(/^data:[^;]+;base64,/, '')
            }
          },
          {
            text: prompt
          }
        ]
      }
    ]
  };

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw {
      message: `Gemini API エラー: ${response.status}`,
      code: 'GEMINI_API_ERROR',
      details: errorBody
    };
  }

  const result = await response.json();

  if (!result.candidates || !result.candidates[0] || !result.candidates[0].content) {
    throw { message: 'Gemini APIからの不正なレスポンス', code: 'GEMINI_INVALID_RESPONSE' };
  }

  const textContent = result.candidates[0].content.parts[0].text;

  // Parse JSON response
  let japaneseAnalysis;
  try {
    japaneseAnalysis = JSON.parse(textContent);
  } catch (e) {
    throw {
      message: 'Geminiのレスポンスをパースできませんでした',
      code: 'GEMINI_PARSE_ERROR'
    };
  }

  // If target language is Japanese, return as-is
  if (targetLang === 'ja') {
    return {
      analysis: {
        shopName: { ja: japaneseAnalysis.shopName },
        category: { ja: japaneseAnalysis.category },
        features: { ja: japaneseAnalysis.features },
        recommendation: { ja: japaneseAnalysis.recommendation }
      },
      analysisLang: 'ja'
    };
  }

  // Translate Japanese analysis to target language
  const translationResults = await Promise.all([
    translateText(japaneseAnalysis.shopName, 'ja', targetLang),
    translateText(japaneseAnalysis.category, 'ja', targetLang),
    translateText(japaneseAnalysis.features.join(', '), 'ja', targetLang),
    translateText(japaneseAnalysis.recommendation, 'ja', targetLang)
  ]);

  const targetLangAnalysis = {
    shopName: translationResults[0],
    category: translationResults[1],
    features: translationResults[2].split(',').map(f => f.trim()),
    recommendation: translationResults[3]
  };

  return {
    analysis: {
      shopName: { ja: japaneseAnalysis.shopName, [targetLang]: targetLangAnalysis.shopName },
      category: { ja: japaneseAnalysis.category, [targetLang]: targetLangAnalysis.category },
      features: { ja: japaneseAnalysis.features, [targetLang]: targetLangAnalysis.features },
      recommendation: { ja: japaneseAnalysis.recommendation, [targetLang]: targetLangAnalysis.recommendation }
    },
    analysisLang: 'ja'
  };
}

// ============================================================================
// Google Translate API
// ============================================================================

async function translateText(text, sourceLang, targetLang) {
  // Check fixed translation table for zh-TW
  if (targetLang === 'zh-TW' && FIXED_TRANSLATIONS_ZH_TW[text.toLowerCase()]) {
    return FIXED_TRANSLATIONS_ZH_TW[text.toLowerCase()];
  }

  const response = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${env.GOOGLE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: text,
        source_language: sourceLang,
        target_language: LANGUAGES[targetLang]?.translationCode || targetLang
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Translation API error: ${response.status}`);
  }

  const result = await response.json();
  return result.data.translations[0].translatedText;
}

// ============================================================================
// Google Places API - Shop Search
// ============================================================================

async function searchPlacesAPI(shopName, searchLanguage) {
  if (!shopName || shopName === '不明' || shopName === 'Unknown') {
    return [];
  }

  try {
    const response = await fetch(
      `https://maps.googleapis.com/maps/api/place/textsearch/json?` +
      `query=${encodeURIComponent(shopName)}&` +
      `language=${searchLanguage}&` +
      `key=${env.GOOGLE_PLACES_API_KEY}`,
      { method: 'GET' }
    );

    if (!response.ok) {
      console.error(`Places API error (${searchLanguage}): ${response.status}`);
      return [];
    }

    const result = await response.json();

    if (!result.results) {
      return [];
    }

    return result.results.map(place => ({
      name: place.name,
      address: place.formatted_address,
      coordinates: {
        lat: place.geometry.location.lat,
        lng: place.geometry.location.lng
      },
      formattedAddress: place.formatted_address,
      rating: place.rating || null,
      user_ratings_total: place.user_ratings_total || null
    }));
  } catch (error) {
    console.error(`Places API error (${searchLanguage}):`, error);
    return [];
  }
}

/**
 * Deduplicate places by name (case-insensitive)
 */
function deduplicatePlaces(places) {
  const seen = new Set();
  return places.filter(place => {
    const key = place.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ============================================================================
// POST /analyze - Image Analysis Handler
// ============================================================================

async function handleAnalyze(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const body = await request.json();
    const { images, targetLang } = body;

    // Validation
    if (!images || !Array.isArray(images) || images.length === 0) {
      return errorResponse('images array is required', 'MISSING_IMAGES', 400);
    }

    if (!targetLang) {
      return errorResponse('targetLang is required', 'MISSING_TARGET_LANG', 400);
    }

    if (!validateLanguageCode(targetLang)) {
      return errorResponse(`Unsupported language: ${targetLang}`, 'UNSUPPORTED_LANGUAGE', 400);
    }

    // Analyze all images
    const results = [];

    for (const base64Image of images) {
      // Check image size
      const sizeValidation = validateBase64Size(base64Image);
      if (!sizeValidation.isValid) {
        results.push({
          error: `Image too large: ${(sizeValidation.size / 1024 / 1024).toFixed(2)}MB (max: ${(sizeValidation.maxSize / 1024 / 1024).toFixed(0)}MB)`,
          code: 'IMAGE_TOO_LARGE'
        });
        continue;
      }

      try {
        // Analyze with Gemini
        const { analysis } = await analyzeImageWithGemini(base64Image, targetLang);

        // Format result
        const resultText = analysis.shopName[targetLang] || analysis.shopName.ja;
        const meaningJa = analysis.recommendation.ja;

        results.push({
          resultText,
          meaningJa,
          shopName: analysis.shopName,
          category: analysis.category,
          features: analysis.features,
          recommendation: analysis.recommendation
        });
      } catch (error) {
        results.push({
          error: error.message || 'Analysis failed',
          code: error.code || 'ANALYSIS_ERROR'
        });
      }
    }

    return successResponse({
      results
    }, 200);

  } catch (error) {
    console.error('Analyze error:', error);
    return errorResponse(
      `Internal error: ${error.message || 'Unknown error'}`,
      'INTERNAL_ERROR',
      500
    );
  }
}

// ============================================================================
// GET /status - Status Check
// ============================================================================

function handleStatus(request) {
  return successResponse({
    service: 'multitransnotes',
    version: '2.1',
    endpoints: ['GET /status', 'POST /translate', 'POST / (TTS)', 'POST /analyze'],
    supportedLanguages: Object.keys(LANGUAGES)
  });
}

// ============================================================================
// POST /translate - Translation Handler
// ============================================================================

async function handleTranslate(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const body = await request.json();
    const { text, targetLang, direction } = body;

    if (!text) {
      return errorResponse('text is required', 'MISSING_TEXT', 400);
    }

    if (!targetLang) {
      return errorResponse('targetLang is required', 'MISSING_TARGET_LANG', 400);
    }

    if (!validateLanguageCode(targetLang)) {
      return errorResponse(`Unsupported language: ${targetLang}`, 'UNSUPPORTED_LANGUAGE', 400);
    }

    // Determine source and target languages based on direction
    let sourceLang, targetLangCode;
    if (direction === 'ja-to-target') {
      sourceLang = 'ja';
      targetLangCode = targetLang;
    } else if (direction === 'target-to-ja') {
      sourceLang = targetLang;
      targetLangCode = 'ja';
    } else {
      return errorResponse('Invalid direction', 'INVALID_DIRECTION', 400);
    }

    const resultText = await translateText(text, sourceLang, targetLangCode);
    const meaningJa = direction === 'ja-to-target' ? text : resultText;

    return successResponse({
      resultText,
      meaningJa,
      direction,
      targetLang
    });

  } catch (error) {
    console.error('Translate error:', error);
    return errorResponse(error.message, 'TRANSLATION_ERROR', 500);
  }
}

// ============================================================================
// POST / - Text-to-Speech Handler
// ============================================================================

async function handleTTS(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const body = await request.json();
    const { text, targetLang, voice, rate = 1.0 } = body;

    if (!text) {
      return errorResponse('text is required', 'MISSING_TEXT', 400);
    }

    if (!targetLang) {
      return errorResponse('targetLang is required', 'MISSING_TARGET_LANG', 400);
    }

    if (!validateLanguageCode(targetLang)) {
      return errorResponse(`Unsupported language: ${targetLang}`, 'UNSUPPORTED_LANGUAGE', 400);
    }

    const langConfig = LANGUAGES[targetLang];
    const selectedVoice = voice || langConfig.ttsVoices[0];

    const response = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${env.GOOGLE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: {
            languageCode: langConfig.ttsCode,
            name: selectedVoice
          },
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: rate
          }
        })
      }
    );

    if (!response.ok) {
      return errorResponse('TTS API error', 'TTS_API_ERROR', 500);
    }

    const result = await response.json();
    return new Response(
      Buffer.from(result.audioContent, 'base64'),
      {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      }
    );

  } catch (error) {
    console.error('TTS error:', error);
    return errorResponse(error.message, 'TTS_ERROR', 500);
  }
}

// ============================================================================
// Main Request Router
// ============================================================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders()
      });
    }

    // Store env globally for use in handler functions
    global.env = env;

    // Route requests
    if (path === '/status' && request.method === 'GET') {
      return handleStatus(request);
    }

    if (path === '/translate' && request.method === 'POST') {
      return handleTranslate(request, env);
    }

    if (path === '/' && request.method === 'POST') {
      return handleTTS(request, env);
    }

    if (path === '/analyze' && request.method === 'POST') {
      return handleAnalyze(request, env);
    }

    // 404
    return new Response(
      JSON.stringify({ status: 'error', error: 'Endpoint not found' }),
      {
        status: 404,
        headers: { 'Content-Type': 'application/json', ...corsHeaders() }
      }
    );
  }
};
