// scripts/create-user.js - Create user accounts for authentication
import { Database } from 'arangojs';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGO_URL || 'http://localhost:8529',
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123',
    database: process.env.ARANGO_DATABASE || 'servient'
  }
};

async function createUser(username, password, orgId, permissions = ['org:read', 'workflow:read']) {
  if (!username || !password || !orgId) {
    console.log('Usage: node scripts/create-user.js <username> <password> <orgId> [permissions]');
    console.log('Example: node scripts/create-user.js admin@company.com mypassword123 <your-org-id>');
    console.log('Example: node scripts/create-user.js user@company.com password123 <your-org-id> "org:read,workflow:read"');
    process.exit(1);
  }
  
  console.log(`🔐 Creating user: ${username} for org: ${orgId}`);
  
  try {
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });
    
    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);
    
    // Ensure users collection exists
    let usersCollection;
    try {
      usersCollection = db.collection('users');
      await usersCollection.get();
    } catch (error) {
      console.log('📦 Creating users collection...');
      usersCollection = await db.createCollection('users');
      
      // Create indexes
      await usersCollection.ensureIndex({ type: 'hash', fields: ['username'], unique: true });
      await usersCollection.ensureIndex({ type: 'hash', fields: ['orgId'] });
    }
    
    // Check if user already exists
    const existingUser = await db.query(`
      FOR user IN users
      FILTER user.username == @username
      RETURN user
    `, { username });
    
    const existingUsers = await existingUser.all();
    if (existingUsers.length > 0) {
      console.log(`⚠️  User ${username} already exists. Updating...`);
    }
    
    // Hash password
    console.log('🔒 Hashing password...');
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);
    
    // Parse permissions if passed as string
    let userPermissions = permissions;
    if (typeof permissions === 'string') {
      userPermissions = permissions.split(',').map(p => p.trim());
    }
    
    const userData = {
      username,
      passwordHash: hashedPassword,
      orgId,
      permissions: userPermissions,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      lastLogin: null,
      loginAttempts: 0
    };
    
    // Upsert user
    if (existingUsers.length > 0) {
      await usersCollection.update(existingUsers[0]._key, userData);
      console.log(`✅ Updated user: ${username}`);
    } else {
      await usersCollection.save(userData);
      console.log(`✅ Created user: ${username}`);
    }
    
    console.log(`📋 Permissions: ${userPermissions.join(', ')}`);
    console.log(`🏢 Organization: ${orgId}`);
    console.log('🎉 User setup complete!');
    
  } catch (error) {
    console.error('❌ Error creating user:', error.message);
    process.exit(1);
  }
}

// Run if called directly
const [username, password, orgId, permissions] = process.argv.slice(2);
createUser(username, password, orgId, permissions).then(() => process.exit(0));