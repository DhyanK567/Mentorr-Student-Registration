import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { closeMongo, connectMongo, verifyRequiredCollections } from '../src/db/mongo.js';

describe('MongoDB connection and startup teacher collection check', () => {
  let mongod: MongoMemoryServer;
  let url: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    url = mongod.getUri();
  });

  afterEach(async () => {
    await closeMongo();
  });

  afterAll(async () => {
    await mongod.stop();
  });

  it('refuses to start if teacher collection is missing and creates nothing', async () => {
    await expect(
      connectMongo({ mongodbUrl: url, database: DEFAULT_FIELD_MAP.databaseName }),
    ).rejects.toThrow(
      new RegExp(`Required teacher collection "${DEFAULT_FIELD_MAP.collections.users}" does not exist`),
    );

    const checkClient = new MongoClient(url);
    await checkClient.connect();
    const cols = await checkClient
      .db(DEFAULT_FIELD_MAP.databaseName)
      .listCollections({}, { nameOnly: true })
      .toArray();
    await checkClient.close();
    expect(cols).toEqual([]);
  });

  it('refuses if database name does not match fieldMap.databaseName', async () => {
    const client = new MongoClient(url);
    await client.connect();
    await expect(verifyRequiredCollections(client.db('other_db'))).rejects.toThrow(
      /Invalid database name/,
    );
    await client.close();
  });

  it('passes startup check when ONLY the teacher collection exists (no mentees collection needed)', async () => {
    const setupClient = new MongoClient(url);
    await setupClient.connect();
    const db = setupClient.db(DEFAULT_FIELD_MAP.databaseName);
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);
    await setupClient.close();

    const connected = await connectMongo({
      mongodbUrl: url,
      database: DEFAULT_FIELD_MAP.databaseName,
    });
    expect(connected.databaseName).toBe(DEFAULT_FIELD_MAP.databaseName);
  });
});
