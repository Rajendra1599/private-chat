import assert from 'assert';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ioc, Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../src/config/db';
import { createApp } from '../src/app';
import { initializeSocketIO } from '../src/socket/socketHandler';
import { ChatSession } from '../src/models/ChatSession';

// Minimal valid 1x1 JPEG buffer (starts with FF D8 FF E0)
const VALID_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

async function runTests() {
  process.env.NODE_ENV = 'test';
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await connectDatabase(uri);

  const app = createApp();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, { cors: { origin: '*' } });
  initializeSocketIO(io);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  console.log(`[Test] Running E2E suite against ${baseUrl}`);

  try {
    // 1. Owner creates a session without face verification
    const createRes = await request(app)
      .post('/api/session/create')
      .send({ title: 'E2E Test Chat' })
      .expect(201);

    const { session, invitationToken, ownerToken } = createRes.body;
    assert.ok(session.sessionId, 'sessionId should exist');
    assert.ok(invitationToken.length >= 64, 'invitationToken should be secure random');
    assert.ok(ownerToken, 'ownerToken should be issued');
    console.log('✓ 1. Owner creates session without face verification');

    // 2. Invalid invitation link rejected
    await request(app)
      .get('/api/session/' + 'a'.repeat(64))
      .expect(404);
    console.log('✓ 2. Invalid invitation link rejected');

    // 3. Recipient opens valid invitation link
    const inviteRes = await request(app)
      .get(`/api/session/${invitationToken}`)
      .expect(200);
    assert.strictEqual(inviteRes.body.sessionId, session.sessionId);
    assert.strictEqual(inviteRes.body.verificationStatus, 'pending');
    console.log('✓ 3. Recipient opens valid invitation link');

    // 4. Verification without consent is rejected
    await request(app)
      .post('/api/session/verify')
      .field('token', invitationToken)
      .field('consentAccepted', 'false')
      .field('faceCountDetected', '1')
      .attach('image', VALID_JPEG_BUFFER, {
        filename: 'face.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);

    // Verification with multiple faces is rejected
    await request(app)
      .post('/api/session/verify')
      .field('token', invitationToken)
      .field('consentAccepted', 'true')
      .field('faceCountDetected', '2')
      .attach('image', VALID_JPEG_BUFFER, {
        filename: 'face.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);

    // Verification with spoofed magic bytes is rejected
    await request(app)
      .post('/api/session/verify')
      .field('token', invitationToken)
      .field('consentAccepted', 'true')
      .field('faceCountDetected', '1')
      .attach('image', Buffer.from('not-an-image'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);
    console.log('✓ 4. Consent, single-face, and magic-byte validation enforced');

    // 5. Recipient completes face verification
    const verifyRes = await request(app)
      .post('/api/session/verify')
      .field('token', invitationToken)
      .field('consentAccepted', 'true')
      .field('livenessChecked', 'true')
      .field('faceCountDetected', '1')
      .attach('image', VALID_JPEG_BUFFER, {
        filename: 'face.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);

    const { recipientToken } = verifyRes.body;
    assert.strictEqual(verifyRes.body.verified, true);
    assert.ok(recipientToken, 'recipientToken should be returned');
    console.log('✓ 5. Recipient face verification succeeded');

    // 6. Unauthorized reuse of single-use link rejected; authorized refresh allowed
    await request(app).get(`/api/session/${invitationToken}`).expect(403);
    const refreshRes = await request(app)
      .get(`/api/session/${invitationToken}`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .expect(200);
    assert.strictEqual(refreshRes.body.isCurrentRecipient, true);
    console.log('✓ 6. Single-use link protected; authorized refresh works');

    // 7. Only Owner can Start Chat after reviewing verification (Recipient gets 403)
    await request(app)
      .post('/api/session/start')
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ sessionId: session.sessionId })
      .expect(403);

    const startRes = await request(app)
      .post('/api/session/start')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessionId: session.sessionId })
      .expect(200);
    assert.strictEqual(startRes.body.session.sessionStatus, 'active');
    console.log('✓ 7. Owner-only Start Chat activated session');

    // 8. Connect both Owner and Recipient via Socket.IO
    const ownerSocket: ClientSocket = ioc(baseUrl, {
      auth: { token: ownerToken, role: 'owner' },
      transports: ['websocket'],
    });
    const recipientSocket: ClientSocket = ioc(baseUrl, {
      auth: { token: recipientToken, role: 'recipient' },
      transports: ['websocket'],
    });

    await Promise.all([
      new Promise<void>((res) => ownerSocket.on('connect', res)),
      new Promise<void>((res) => recipientSocket.on('connect', res)),
    ]);

    await Promise.all([
      new Promise<void>((res, rej) =>
        ownerSocket.emit(
          'join-session',
          { sessionId: session.sessionId },
          (ack: { ok: boolean; error?: string }) =>
            ack.ok ? res() : rej(new Error(ack.error))
        )
      ),
      new Promise<void>((res, rej) =>
        recipientSocket.emit(
          'join-session',
          { sessionId: session.sessionId },
          (ack: { ok: boolean; error?: string }) =>
            ack.ok ? res() : rej(new Error(ack.error))
        )
      ),
    ]);
    console.log('✓ 8. Owner and Recipient connected and joined Socket.IO room');

    // 9. Real-time text message with 5s expiration metadata
    const receivedByRecipient = new Promise<{
      text: string;
      createdAt: string;
      expiresAt: string;
    }>((resolve) => {
      recipientSocket.once('receive-message', resolve);
    });

    ownerSocket.emit('send-message', {
      sessionId: session.sessionId,
      text: 'Hello securely!',
      clientMessageId: 'msg_1',
    });

    const msgPayload = await receivedByRecipient;
    assert.strictEqual(msgPayload.text, 'Hello securely!');
    const diffMs =
      new Date(msgPayload.expiresAt).getTime() -
      new Date(msgPayload.createdAt).getTime();
    assert.strictEqual(diffMs, 5000, 'Default expiresAt should be +5000ms');
    console.log('✓ 9. Real-time text message delivered with 5s ephemeral window');

    // 10. Image upload + Socket.IO delivery + protected download
    const uploadRes = await request(app)
      .post('/api/upload/image')
      .set('Authorization', `Bearer ${recipientToken}`)
      .field('sessionId', session.sessionId)
      .attach('image', VALID_JPEG_BUFFER, {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);

    const receivedImageByOwner = new Promise<{ imageReference: string }>((resolve) => {
      ownerSocket.once('image-received', resolve);
    });

    recipientSocket.emit('send-image', {
      sessionId: session.sessionId,
      imageReference: uploadRes.body.imageReference,
      imageMeta: uploadRes.body.imageMeta,
      clientMessageId: 'img_1',
    });

    const imgPayload = await receivedImageByOwner;
    assert.strictEqual(imgPayload.imageReference, uploadRes.body.imageReference);

    // Owner can fetch protected image; unauthenticated cannot
    await request(app).get(uploadRes.body.imageReference).expect(401);
    await request(app)
      .get(uploadRes.body.imageReference)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    console.log('✓ 10. Image upload, Socket.IO delivery, and protected access verified');

    // 11. Owner history retains messages; unauthorized users blocked
    await request(app)
      .get(`/api/message/history/${session.sessionId}`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .expect(403);

    const otherOwnerRes = await request(app).post('/api/owner/init').expect(200);
    await request(app)
      .get(`/api/owner/session/${session.sessionId}`)
      .set('Authorization', `Bearer ${otherOwnerRes.body.ownerToken}`)
      .expect(403);

    const historyRes = await request(app)
      .get(`/api/owner/session/${session.sessionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    assert.strictEqual(historyRes.body.messages.length, 2);
    assert.strictEqual(historyRes.body.verifications.length, 1);
    assert.ok(historyRes.body.events.length >= 3);
    console.log('✓ 11. Authorized owner history & cross-owner isolation verified');

    // 12. Termination broadcasts session-ended to both & blocks further messages
    const endedPromise = Promise.all([
      new Promise<{ reason: string }>((res) => ownerSocket.once('session-ended', res)),
      new Promise<{ reason: string }>((res) =>
        recipientSocket.once('session-ended', res)
      ),
    ]);

    await request(app)
      .post('/api/session/end')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessionId: session.sessionId, reason: 'ended_by_owner' })
      .expect(200);

    const [ownerEnd, recEnd] = await endedPromise;
    assert.strictEqual(ownerEnd.reason, 'ended_by_owner');
    assert.strictEqual(recEnd.reason, 'ended_by_owner');

    await request(app)
      .post('/api/message/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessionId: session.sessionId, text: 'After end' })
      .expect(409);
    console.log('✓ 12. Session termination & post-end blocking verified');

    // 13. Expired invitation link rejected
    const expCreate = await request(app)
      .post('/api/session/create')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Expired Test' })
      .expect(201);
    await ChatSession.updateOne(
      { sessionId: expCreate.body.session.sessionId },
      { expiresAt: new Date(Date.now() - 60000) }
    );
    await request(app)
      .get(`/api/session/${expCreate.body.invitationToken}`)
      .expect(410);
    console.log('✓ 13. Expired invitation link rejected');

    ownerSocket.disconnect();
    recipientSocket.disconnect();
    console.log('\nALL 13 E2E INTEGRATION CHECKS PASSED!');
  } finally {
    io.close();
    server.close();
    await disconnectDatabase();
    await mongod.stop();
  }
}

runTests().catch((err) => {
  console.error('E2E Test Failed:', err);
  process.exit(1);
});
