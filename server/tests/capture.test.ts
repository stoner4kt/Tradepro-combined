import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import type express from 'express';
import { createApp } from '../src/app.js';
import { authToken } from './helpers.js';

describe('Private capture history + dashboard', () => {
  let app: express.Express;
  let token: string;

  beforeAll(async () => {
    app = createApp();
    token = await authToken(app, 'capture-history@example.com');
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

  it('lists capture history and email logs for authenticated users', async () => {
    const captures = await request(app).get('/api/captures').set(auth());
    expect(captures.status).toBe(200);
    expect(captures.body.captures).toEqual([]);

    const emails = await request(app).get('/api/captures/emails').set(auth());
    expect(emails.status).toBe(200);
    expect(emails.body.emailLogs).toEqual([]);
  });

  it('returns dashboard stats without assuming legacy public captures exist', async () => {
    const res = await request(app).get('/api/dashboard/stats').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.stats.totalLeads).toBe(0);
    expect(res.body.stats.emailsSent).toBe(0);
  });

  it('returns dashboard activity', async () => {
    const res = await request(app).get('/api/dashboard/activity').set(auth());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.captures)).toBe(true);
    expect(Array.isArray(res.body.emailLogs)).toBe(true);
  });

  it('rejects protected dashboard routes without auth', async () => {
    const res = await request(app).get('/api/dashboard/stats');
    expect(res.status).toBe(401);
  });
});
