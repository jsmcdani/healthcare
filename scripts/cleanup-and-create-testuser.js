// Clean up all testusers and create one clean test user
import { Database } from 'arangojs';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

async function getOrgId() {
  if (process.argv[2]) return process.argv[2];
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
}

async function cleanupAndCreateTestUser() {
  const db = new Database({
    url: process.env.ARANGODB_URL || 'http://localhost:8529',
    databaseName: process.env.ARANGODB_DATABASE || 'servient'
  });
  
  await db.useBasicAuth(
    process.env.ARANGODB_USERNAME || 'root',
    process.env.ARANGODB_PASSWORD || 'servient123'
  );

  try {
    console.log('🧹 Cleaning up existing test users...');
    
    // Remove all users with username "testuser" 
    await db.query(`
      FOR user IN users
      FILTER user.username == "testuser"
      REMOVE user IN users
    `);
    
    // Remove any users with test emails
    await db.query(`
      FOR user IN users
      FILTER user.email LIKE "%test%" OR user.email LIKE "%testuser%"
      REMOVE user IN users
    `);
    
    console.log('✅ Removed existing test users');
    
    // Create one clean test user
    const username = 'testuser';
    const password = 'testpass123';
    const orgId = await getOrgId();
    
    // Hash the password
    const passwordHash = await bcrypt.hash(password, 10);
    
    const testUser = {
      _key: `testuser_${Date.now()}`,
      username,
      passwordHash,
      email: 'testuser@example.com',
      orgId,
      userId: `user_${Date.now()}`,
      role: 'user',
      status: 'active',
      loginAttempts: 0,
      createdAt: new Date().toISOString(),
      permissions: ['workflows:read', 'workflows:write', 'admin']
    };
    
    await db.collection('users').save(testUser);
    
    console.log('✅ Created clean test user:');
    console.log('   Username:', username);
    console.log('   Password:', password);
    console.log('   Org ID:', orgId);
    console.log('');
    console.log('🧪 Test login command:');
    console.log(`curl -X POST -H "Content-Type: application/json" -d '{"username":"${username}","password":"${password}"}' http://localhost:3001/api/auth/login`);
    
  } catch (error) {
    console.error('❌ Error during cleanup:', error.message);
    process.exit(1);
  }
}

cleanupAndCreateTestUser();