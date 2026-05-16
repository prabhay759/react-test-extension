/**
 * Upwork – search job feed and submit proposals via Playwright.
 *
 * Strategy:
 *   1. Log in (session cookie cached in upwork-session.json)
 *   2. Search "my best match" feed for open jobs
 *   3. For each job: scrape title + description → generate cover letter → submit
 */

import { chromium } from 'playwright';
import { generateCoverLetter } from '../cover-letter.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_FILE = path.join(__dirname, '..', 'upwork-session.json');

const BASE = 'https://www.upwork.com';

async function saveSession(context) {
  await context.storageState({ path: SESSION_FILE });
}

async function loadSession(browser) {
  if (fs.existsSync(SESSION_FILE)) {
    return browser.newContext({ storageState: SESSION_FILE });
  }
  return browser.newContext();
}

async function login(page) {
  const { UPWORK_EMAIL, UPWORK_PASSWORD } = process.env;
  if (!UPWORK_EMAIL || !UPWORK_PASSWORD) {
    throw new Error('UPWORK_EMAIL / UPWORK_PASSWORD not set in .env');
  }

  await page.goto(`${BASE}/ab/account-security/login`);
  await page.fill('#login_username', UPWORK_EMAIL);
  await page.click('[data-test="submit-btn"]');
  await page.waitForSelector('#login_password', { timeout: 10_000 });
  await page.fill('#login_password', UPWORK_PASSWORD);
  await page.click('[data-test="submit-btn"]');
  await page.waitForURL(`${BASE}/nx/find-work/**`, { timeout: 30_000 });
  console.log('[Upwork] Logged in');
}

async function isLoggedIn(page) {
  await page.goto(`${BASE}/nx/find-work/best-matches`);
  return page.url().includes('/find-work');
}

async function scrapeJobs(page, max) {
  await page.goto(`${BASE}/nx/find-work/best-matches`);
  await page.waitForSelector('[data-test="job-tile"]', { timeout: 20_000 });

  const jobs = await page.evaluate((limit) => {
    const tiles = [...document.querySelectorAll('[data-test="job-tile"]')].slice(0, limit);
    return tiles.map((tile) => ({
      title: tile.querySelector('[data-test="job-title"]')?.innerText?.trim() ?? '',
      url: tile.querySelector('a[data-test="job-title-link"]')?.href ?? '',
      description: tile.querySelector('[data-test="job-description-text"]')?.innerText?.trim() ?? '',
      budget: tile.querySelector('[data-test="budget"]')?.innerText?.trim() ?? '',
    }));
  }, max);

  return jobs.filter((j) => j.url);
}

async function applyToJob(page, job, coverLetter) {
  await page.goto(job.url);
  await page.waitForSelector('[data-test="submit-proposal-cta"]', { timeout: 15_000 });
  await page.click('[data-test="submit-proposal-cta"]');

  // Fill cover letter textarea
  await page.waitForSelector('textarea[data-test="cover-letter"]', { timeout: 15_000 });
  await page.fill('textarea[data-test="cover-letter"]', coverLetter);

  // Set hourly bid if visible
  const bidInput = page.locator('[data-test="hourly-rate-input"]');
  if (await bidInput.isVisible()) {
    await bidInput.fill(process.env.HOURLY_RATE || '75');
  }

  // Submit — comment out & replace with a click to enable real submissions
  // await page.click('[data-test="submit-proposal-btn"]');
  console.log(`[Upwork] Proposal ready for: ${job.title} (submission disabled – enable in code)`);
}

export async function runUpwork(profile) {
  const max = parseInt(process.env.MAX_APPLICATIONS_PER_PLATFORM || '5', 10);
  const headless = process.env.HEADLESS !== 'false';

  const browser = await chromium.launch({ headless });
  const context = await loadSession(browser);
  const page = await context.newPage();

  const loggedIn = await isLoggedIn(page);
  if (!loggedIn) {
    await login(page);
    await saveSession(context);
  }

  const jobs = await scrapeJobs(page, max);
  console.log(`[Upwork] Found ${jobs.length} job(s)`);

  for (const job of jobs) {
    console.log(`[Upwork] Generating cover letter for: ${job.title}`);
    const letter = await generateCoverLetter(profile, {
      ...job,
      platform: 'Upwork',
    });
    await applyToJob(page, job, letter);
  }

  await browser.close();
  return jobs.length;
}
