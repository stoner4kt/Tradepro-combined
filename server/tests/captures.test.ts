import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('Capture API', () => {
  it('does not expose the legacy public capture POST route', async () => {
    const app = createApp();
    const registration = await request(app).post('/api/auth/register').send({
      email: 'capture-route-removal@example.test',
      password: 'S3cure!TradePro2026',
    });
    expect(registration.status).toBe(201);
    const cookie = (registration.headers['set-cookie'] as string[]).find(value => value.startsWith('tradepro_session='));
    expect(cookie).toBeDefined();

    const response = await request(app)
      .post('/api/capture/public')
      .set('Cookie', cookie!.split(';', 1)[0])
      .send({ email: 'visitor@example.test' });
    expect(response.status).toBe(404);
  });
});
