/**
 * Freelancer.com – browse contest/project listings and submit bids via Playwright.
 */

import { chromium } from 'playwright';
import { generateCoverLetter } from '../cover-letter.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_FILE = path.join(__dirname, '..', 'freelancer-session.json');

const BASE = 'https://www.freelancer.com';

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
  const { FREELANCER_EMAIL, FREELANCER_PASSWORD } = process.env;
  if (!FREELANCER_EMAIL || !FREELANCER_PASSWORD) {
    throw new Error('FREELANCER_EMAIL / FREELANCER_PASSWORD not set in .env');
  }

  await page.goto(`${BASE}/login`);
  await page.fill('#emailOrUsernameInput', FREELANCER_EMAIL);
  await page.fill('#passwordInput', FREELANCER_PASSWORD);
  await page.click('[data-automation-id="login-button"]');
  await page.waitForURL(`${BASE}/dashboard`, { timeout: 30_000 });
  console.log('[Freelancer] Logged in');
}

async function isLoggedIn(page) {
  await page.goto(`${BASE}/dashboard`);
  return !page.url().includes('/login');
}

async function scrapeJobs(page, max) {
  await page.goto(`${BASE}/jobs/`);
  await page.waitForSelector('.JobSearchCard-item', { timeout: 20_000 });

  const jobs = await page.evaluate((limit) => {
    const cards = [...document.querySelectorAll('.JobSearchCard-item')].slice(0, limit);
    return cards.map((card) => ({
      title: card.querySelector('.JobSearchCard-primary-heading a')?.innerText?.trim() ?? '',
      url: card.querySelector('.JobSearchCard-primary-heading a')?.href ?? '',
      description: card.querySelector('.JobSearchCard-primary-description')?.innerText?.trim() ?? '',
      budget: card.querySelector('.JobSearchCard-primary-price')?.innerText?.trim() ?? '',
    }));
  }, max);

  return jobs.filter((j) => j.url);
}

async function bidOnJob(page, job, coverLetter) {
  await page.goto(job.url);
  await page.waitForSelector('.Bid-form', { timeout: 15_000 });

  // Description / cover letter
  const descriptionField = page.locator('textarea[name="description"]');
  await descriptionField.fill(coverLetter);

  // Bid amount
  const bidAmount = page.locator('input[name="amount"]');
  if (await bidAmount.isVisible()) {
    await bidAmount.fill(process.env.HOURLY_RATE || '75');
  }

  // Period (days)
  const periodField = page.locator('input[name="period"]');
  if (await periodField.isVisible()) {
    await periodField.fill('7');
  }

  // Submit — uncomment to enable real bids
  // await page.click('button[type="submit"].Bid-submit');
  console.log(`[Freelancer] Bid ready for: ${job.title} (submission disabled – enable in code)`);
}

export async function runFreelancer(profile) {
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
  console.log(`[Freelancer] Found ${jobs.length} job(s)`);

  for (const job of jobs) {
    console.log(`[Freelancer] Generating cover letter for: ${job.title}`);
    const letter = await generateCoverLetter(profile, {
      ...job,
      platform: 'Freelancer.com',
    });
    await bidOnJob(page, job, letter);
  }

  await browser.close();
  return jobs.length;
}
