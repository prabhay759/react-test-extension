/**
 * Generate tailored cover letters / proposals using the Claude API.
 * Uses prompt caching to avoid re-sending the profile context on every call.
 */

import Anthropic from '@anthropic-ai/sdk';

let client;

function getClient() {
  if (!client) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set in .env');
    }
    client = new Anthropic();
  }
  return client;
}

/**
 * Build a concise markdown summary of the LinkedIn profile.
 * This becomes the cached system context.
 */
function profileToMarkdown(profile) {
  const skills = profile.skills.length ? profile.skills.join(', ') : 'Not listed';
  const experience = profile.positions
    .map((p) => {
      const current = p.isCurrent ? ' (current)' : '';
      return `- **${p.title}** at ${p.company || 'Unknown'}${current}${p.description ? ': ' + p.description : ''}`;
    })
    .join('\n');

  return `
# Freelancer Profile
**Name:** ${profile.name}
**Headline:** ${profile.headline || 'Freelance Professional'}
**Email:** ${profile.email}

## Skills
${skills}

## Experience
${experience || 'No positions listed.'}
`.trim();
}

/**
 * Generate a cover letter for a single job listing.
 *
 * @param {object} profile  - normalised LinkedIn profile from linkedin.fetchProfile()
 * @param {object} job      - { title, description, platform, budget? }
 * @returns {Promise<string>} the generated proposal text
 */
export async function generateCoverLetter(profile, job) {
  const anthropic = getClient();
  const profileMd = profileToMarkdown(profile);
  const hourlyRate = process.env.HOURLY_RATE || '75';

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: [
      {
        type: 'text',
        text: `You are a professional freelance proposal writer. Write compelling, concise, and personalised cover letters that directly address the client's needs. Keep proposals under 250 words unless the job demands more detail. Do NOT use generic filler phrases.\n\nHere is the freelancer's profile:\n\n${profileMd}`,
        // Cache the profile so it is not re-sent on every job application
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [
      {
        role: 'user',
        content: `Write a proposal for the following ${job.platform} job listing.

**Job Title:** ${job.title}
**Budget / Rate:** ${job.budget || 'Not specified'}
**My desired rate:** $${hourlyRate}/hr

**Job Description:**
${job.description}

Requirements:
- Open with a specific hook referencing the job, not a generic greeting
- Show 1-2 directly relevant experiences from my profile
- Mention my rate naturally (only if appropriate for the platform)
- End with a clear call-to-action
- Plain text only, no markdown`,
      },
    ],
  });

  return response.content[0].text.trim();
}
