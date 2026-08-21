const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ---------- 配置 ----------
const UPSTREAMS = [
  'https://api.winters.ltd',
  'https://api.rajan-vasoya.xyz',
  'https://api.music.imiru.app',
  'https://cloudmusic-api.vercel.app',
  'https://music-api.gh520.xyz'
];
const TIMEOUT = 6000;          // 6 秒超时
const MAX_RETRIES = 2;         // 每个上游重试次数
const CACHE_TTL = 10 * 60 * 1000; // 缓存 10 分钟

// ---------- 内存缓存 ----------
const cache = new Map();

function getCacheKey(path, query) {
  return `${path}?${new URLSearchParams(query).toString()}`;
}

function getCached(key) {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.timestamp < CACHE_TTL) {
    return entry.data;
  }
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

// ---------- 回退数据（您提供的） ----------
const FALLBACK_SONGS = {
  code: 200,
  data: [
    { id: "1", name: "起风了", ar: [{ name: "买辣椒也用券" }], al: { name: "起风了", picUrl: "" } },
    { id: "2", name: "Lemon", ar: [{ name: "米津玄师" }], al: { name: "Lemon", picUrl: "" } },
    { id: "3", name: "光るなら", ar: [{ name: "Goose house" }], al: { name: "光るなら", picUrl: "" } },
    { id: "4", name: "打上花火", ar: [{ name: "DAOKO" }], al: { name: "打上花火", picUrl: "" } },
    { id: "5", name: "红莲华", ar: [{ name: "LiSA" }], al: { name: "红莲华", picUrl: "" } }
  ]
};

// ---------- 通用请求函数（带重试） ----------
async function fetchWithRetry(url, retries = MAX_RETRIES) {
  let lastError;
  for (let i = 0; i <= retries; i++) {
    try {
      const response = await axios.get(url, {
        timeout: TIMEOUT,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MyMusicAPI)' }
      });
      return response.data;
    } catch (error) {
      lastError = error;
      if (i < retries) {
        await new Promise(resolve => setTimeout(resolve, 300 * (i + 1)));
      }
    }
  }
  throw lastError;
}

// ---------- 路由处理 ----------
app.get('/artist/songs', async (req, res) => {
  const uid = req.query.uid;
  if (!uid) {
    return res.status(400).json({ error: 'Missing uid parameter' });
  }

  const cacheKey = getCacheKey('/artist/songs', { uid });
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  // 尝试所有上游
  for (const baseUrl of UPSTREAMS) {
    try {
      const url = `${baseUrl}/artist/songs?uid=${uid}`;
      const data = await fetchWithRetry(url);
      // 如果数据有效，则缓存并返回
      if (data && (data.data || data.songs || data.code === 200)) {
        setCache(cacheKey, data);
        return res.json(data);
      }
    } catch (error) {
      console.warn(`[${baseUrl}] failed:`, error.message);
    }
  }

  // 所有上游失败，返回回退数据
  console.warn('All upstream failed, returning fallback songs.');
  res.json(FALLBACK_SONGS);
});

app.get('/song/url', async (req, res) => {
  const id = req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Missing id parameter' });
  }

  const cacheKey = getCacheKey('/song/url', { id });
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  for (const baseUrl of UPSTREAMS) {
    try {
      const url = `${baseUrl}/song/url?id=${id}`;
      const data = await fetchWithRetry(url);
      if (data && (data.data || data.url || data.code === 200)) {
        setCache(cacheKey, data);
        return res.json(data);
      }
    } catch (error) {
      console.warn(`[${baseUrl}] failed:`, error.message);
    }
  }

  // 无法获取播放地址，返回错误
  res.status(502).json({
    error: 'Unable to fetch song URL',
    note: 'Please try again later.'
  });
});

app.get('/lyric', async (req, res) => {
  const id = req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Missing id parameter' });
  }

  const cacheKey = getCacheKey('/lyric', { id });
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  for (const baseUrl of UPSTREAMS) {
    try {
      const url = `${baseUrl}/lyric?id=${id}`;
      const data = await fetchWithRetry(url);
      if (data && (data.data || data.lyric || data.code === 200)) {
        setCache(cacheKey, data);
        return res.json(data);
      }
    } catch (error) {
      console.warn(`[${baseUrl}] failed:`, error.message);
    }
  }

  res.status(502).json({
    error: 'Unable to fetch lyrics',
    note: 'Please try again later.'
  });
});

// ---------- 健康检查 ----------
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Music API is running.' });
});

// 导出为 Vercel Serverless Function
module.exports = app;
