// Create test user with username/password for API testing
import { Database } from 'arangojs';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

async function createTestUser() {
  const db = new Database({
    url: process.env.ARANGODB_URL || 'http://localhost:8529',
    databaseName: process.env.ARANGODB_DATABASE || 'servient'
  });
  
  await db.useBasicAuth(
    process.env.ARANGODB_USERNAME || 'root',
    process.env.ARANGODB_PASSWORD || 'servient123'
  );

  try {
    const username = 'testuser';
    const password = 'testpass123';
    const orgId = 'org_22178ed61c24'; // From previous create-org
    
    // Hash the password
    const passwordHash = await bcrypt.hash(password, 10);
    
    // Create or update test user with login credentials
    const testUser = {
      _key: `test_user_${Date.now()}`,
      username,
      passwordHash,
      email: 'testuser@test.com',
      orgId,
      role: 'user',
      status: 'active',
      loginAttempts: 0,
      createdAt: new Date().toISOString(),
      permissions: ['workflows:read', 'workflows:write']
    };
    
    await db.collection('users').save(testUser);
    
    console.log('✅ Test user created successfully!');
    console.log('Username:', username);
    console.log('Password:', password);
    console.log('Org ID:', orgId);
    console.log('');
    console.log('🧪 Test login with:');
    console.log(`curl -X POST -H "Content-Type: application/json" -d '{"username":"${username}","password":"${password}"}' http://localhost:3001/api/auth/login`);
    
  } catch (error) {
    console.error('❌ Error creating test user:', error.message);
    process.exit(1);
  }
}

createTestUser();