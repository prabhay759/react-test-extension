/**
 * Freelance Auto-Apply – entry point
 *
 * Usage:
 *   node index.js auth-linkedin   # one-time OAuth flow to get LinkedIn token
 *   node index.js apply           # run the application loop
 *   node index.js                 # same as apply
 */

import 'dotenv/config';
import { runLinkedInAuth, fetchProfile } from './linkedin.js';
import { runUpwork } from './platforms/upwork.js';
import { runFreelancer } from './platforms/freelancer.js';
import { runFiverr } from './platforms/fiverr.js';

const command = process.argv[2] ?? 'apply';

async function apply() {
  console.log('Fetching LinkedIn profile…');
  const profile = await fetchProfile();
  console.log(`Profile loaded: ${profile.name} — ${profile.headline}`);
  console.log(`Skills: ${profile.skills.join(', ') || '(none)'}\n`);

  const platforms = (process.env.TARGET_PLATFORMS ?? 'upwork,freelancer,fiverr')
    .split(',')
    .map((s) => s.trim().toLowerCase());

  const results = {};

  for (const platform of platforms) {
    try {
      console.log(`\n${'─'.repeat(50)}`);
      console.log(`Running: ${platform.toUpperCase()}`);
      console.log('─'.repeat(50));

      if (platform === 'upwork') results.upwork = await runUpwork(profile);
      else if (platform === 'freelancer') results.freelancer = await runFreelancer(profile);
      else if (platform === 'fiverr') results.fiverr = await runFiverr(profile);
      else console.warn(`Unknown platform: ${platform}`);
    } catch (err) {
      console.error(`[${platform}] Error: ${err.message}`);
      results[platform] = `ERROR: ${err.message}`;
    }
  }

  console.log('\n\nSummary');
  console.log('═'.repeat(40));
  for (const [platform, count] of Object.entries(results)) {
    console.log(`  ${platform.padEnd(12)} → ${count}`);
  }
}

if (command === 'auth-linkedin') {
  await runLinkedInAuth();
} else if (command === 'apply' || command === undefined) {
  await apply();
} else {
  console.error(`Unknown command: ${command}`);
  console.error('Usage: node index.js [auth-linkedin | apply]');
  process.exit(1);
}
