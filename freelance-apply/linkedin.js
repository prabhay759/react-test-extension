/**
 * LinkedIn OAuth 2.0 + Profile API
 *
 * Flow:
 *   1. `node index.js auth-linkedin`  → opens browser for OAuth consent
 *   2. Callback saves access token to .env
 *   3. `fetchProfile()` returns a normalised profile object used by other modules
 */

import axios from 'axios';
import express from 'express';
import open from 'open';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.join(__dirname, '.env');

const SCOPES = ['openid', 'profile', 'email', 'w_member_social'].join('%20');

/** Build the LinkedIn authorisation URL */
function buildAuthUrl() {
  const { LINKEDIN_CLIENT_ID, LINKEDIN_REDIRECT_URI } = process.env;
  if (!LINKEDIN_CLIENT_ID) throw new Error('LINKEDIN_CLIENT_ID is not set in .env');
  return (
    `https://www.linkedin.com/oauth/v2/authorization` +
    `?response_type=code` +
    `&client_id=${LINKEDIN_CLIENT_ID}` +
    `&redirect_uri=${encodeURIComponent(LINKEDIN_REDIRECT_URI)}` +
    `&scope=${SCOPES}&state=freelance-apply`
  );
}

/** Exchange auth code for access token and persist it to .env */
async function exchangeCode(code) {
  const { LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, LINKEDIN_REDIRECT_URI } = process.env;
  const res = await axios.post(
    'https://www.linkedin.com/oauth/v2/accessToken',
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: LINKEDIN_CLIENT_ID,
      client_secret: LINKEDIN_CLIENT_SECRET,
      redirect_uri: LINKEDIN_REDIRECT_URI,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  const token = res.data.access_token;
  process.env.LINKEDIN_ACCESS_TOKEN = token;

  // Persist token back to .env file
  let envContent = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  if (envContent.includes('LINKEDIN_ACCESS_TOKEN=')) {
    envContent = envContent.replace(/LINKEDIN_ACCESS_TOKEN=.*/m, `LINKEDIN_ACCESS_TOKEN=${token}`);
  } else {
    envContent += `\nLINKEDIN_ACCESS_TOKEN=${token}`;
  }
  fs.writeFileSync(ENV_PATH, envContent);
  console.log('LinkedIn access token saved to .env');
  return token;
}

/**
 * Start a temporary local server to receive the OAuth callback,
 * open the LinkedIn consent page, and wait for the token.
 */
export async function runLinkedInAuth() {
  return new Promise((resolve, reject) => {
    const app = express();
    const server = app.listen(3000, async () => {
      console.log('Waiting for LinkedIn OAuth callback on http://localhost:3000 …');
      const url = buildAuthUrl();
      await open(url);
      console.log(`If the browser did not open, visit:\n${url}`);
    });

    app.get('/auth/linkedin/callback', async (req, res) => {
      const { code, error, error_description } = req.query;
      if (error) {
        res.send(`Auth error: ${error_description}`);
        server.close();
        return reject(new Error(error_description));
      }
      try {
        const token = await exchangeCode(code);
        res.send('Authentication successful! You can close this tab.');
        server.close();
        resolve(token);
      } catch (err) {
        res.send(`Token exchange failed: ${err.message}`);
        server.close();
        reject(err);
      }
    });
  });
}

/** Fetch and normalise the user's LinkedIn profile */
export async function fetchProfile() {
  const token = process.env.LINKEDIN_ACCESS_TOKEN;
  if (!token) {
    throw new Error(
      'No LinkedIn access token found. Run `npm run auth:linkedin` first.'
    );
  }

  const headers = { Authorization: `Bearer ${token}` };

  // UserInfo endpoint (OpenID Connect) – name, email, picture
  const userInfoRes = await axios.get('https://api.linkedin.com/v2/userinfo', { headers });
  const userInfo = userInfoRes.data;

  // Full profile (requires r_liteprofile or r_fullprofile)
  let positions = [];
  let skills = [];
  let headline = '';

  try {
    const profileRes = await axios.get(
      'https://api.linkedin.com/v2/me?projection=(id,localizedHeadline,positions,skills)',
      { headers }
    );
    const raw = profileRes.data;
    headline = raw.localizedHeadline || '';
    positions = (raw.positions?.values || []).map((p) => ({
      title: p.title,
      company: p.company?.name,
      startDate: p.startDate,
      endDate: p.endDate,
      isCurrent: p.isCurrent,
      description: p.description,
    }));
    skills = (raw.skills?.values || []).map((s) => s.skill?.name).filter(Boolean);
  } catch {
    // r_fullprofile may not be available on all apps — degrade gracefully
    console.warn('Could not fetch full profile; some fields will be empty.');
  }

  return {
    name: userInfo.name,
    email: userInfo.email,
    picture: userInfo.picture,
    headline,
    positions,
    skills,
  };
}
