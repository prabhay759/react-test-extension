/**
 * Fiverr – send custom offers/responses to buyer requests via Playwright.
 *
 * Fiverr's main flow for freelancers to proactively reach clients is
 * "Buyer Requests" (now "Briefs" on newer accounts). This module handles both.
 */

import { chromium } from 'playwright';
import { generateCoverLetter } from '../cover-letter.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_FILE = path.join(__dirname, '..', 'fiverr-session.json');

const BASE = 'https://www.fiverr.com';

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
  const { FIVERR_EMAIL, FIVERR_PASSWORD } = process.env;
  if (!FIVERR_EMAIL || !FIVERR_PASSWORD) {
    throw new Error('FIVERR_EMAIL / FIVERR_PASSWORD not set in .env');
  }

  await page.goto(`${BASE}/login`);
  // Fiverr shows a "Continue with email" button first
  const emailBtn = page.locator('button:has-text("Continue with email")');
  if (await emailBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await emailBtn.click();
  }
  await page.fill('input[type="text"][name="email"], input[type="email"]', FIVERR_EMAIL);
  await page.fill('input[type="password"]', FIVERR_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE}/**`, { timeout: 30_000 });
  console.log('[Fiverr] Logged in');
}

async function isLoggedIn(page) {
  await page.goto(BASE);
  // Logged-in Fiverr shows a user avatar menu
  const avatar = page.locator('[class*="user-avatar"], [data-testid="user-avatar"]');
  return avatar.isVisible({ timeout: 5_000 }).catch(() => false);
}

async function scrapeBriefs(page, max) {
  // Try "Briefs" first (newer interface), fall back to legacy Buyer Requests
  await page.goto(`${BASE}/seller/briefs`).catch(() =>
    page.goto(`${BASE}/users/buyer_requests`)
  );

  await page.waitForTimeout(3_000);

  const jobs = await page.evaluate((limit) => {
    // Brief cards (new UI)
    let cards = [...document.querySelectorAll('[class*="brief-card"], [data-testid="brief-item"]')];
    if (!cards.length) {
      // Legacy buyer requests
      cards = [...document.querySelectorAll('.req-item, .request-list-item')];
    }
    return cards.slice(0, limit).map((card) => ({
      title: card.querySelector('h3, .title, [class*="title"]')?.innerText?.trim() ?? 'Untitled',
      description: card.querySelector('p, .desc, [class*="desc"], [class*="detail"]')?.innerText?.trim() ?? '',
      budget: card.querySelector('[class*="budget"], [class*="price"]')?.innerText?.trim() ?? '',
      url: card.querySelector('a')?.href ?? '',
    }));
  }, max);

  return jobs.filter((j) => j.title !== 'Untitled' || j.description);
}

async function sendOffer(page, job, coverLetter) {
  if (job.url) {
    await page.goto(job.url);
    await page.waitForTimeout(2_000);
  }

  const offerBtn = page.locator('button:has-text("Send Offer"), button:has-text("Apply"), a:has-text("Send Offer")');
  if (await offerBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await offerBtn.click();
    await page.waitForTimeout(1_500);
  }

  const textarea = page.locator('textarea').first();
  if (await textarea.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await textarea.fill(coverLetter);
  }

  // Submit — uncomment to enable real offers
  // const submitBtn = page.locator('button[type="submit"], button:has-text("Send")');
  // await submitBtn.click();
  console.log(`[Fiverr] Offer ready for: ${job.title} (submission disabled – enable in code)`);
}

export async function runFiverr(profile) {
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

  const jobs = await scrapeBriefs(page, max);
  console.log(`[Fiverr] Found ${jobs.length} brief(s)`);

  for (const job of jobs) {
    console.log(`[Fiverr] Generating cover letter for: ${job.title}`);
    const letter = await generateCoverLetter(profile, {
      ...job,
      platform: 'Fiverr',
    });
    await sendOffer(page, job, letter);
  }

  await browser.close();
  return jobs.length;
}
