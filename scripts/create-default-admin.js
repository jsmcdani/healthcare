#!/usr/bin/env node
// scripts/create-default-admin.js
// Creates the default admin user admin@servient.com with password admin123

import { Database } from 'arangojs';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGODB_URL || 'http://localhost:8529',
    username: process.env.ARANGODB_USERNAME || 'root',
    password: process.env.ARANGODB_PASSWORD || 'servient123',
    database: process.env.ARANGODB_DATABASE || 'servient'
  }
};

async function createDefaultAdmin() {
  console.log('👤 Creating default admin user: admin@servient.com...');

  try {
    // Connect to database
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });

    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);

    const users = db.collection('users');

    // Check if admin already exists
    try {
      const existingAdmin = await users.document('admin_servient');
      console.log('📋 Default admin user already exists');
      return existingAdmin;
    } catch (error) {
      // User doesn't exist, create it
    }

    // Hash the password
    const passwordHash = await bcrypt.hash('admin123', 12);

    // Create the default admin user
    const adminUser = {
      _key: 'admin_servient',
      username: 'admin@servient.com',
      email: 'admin@servient.com',
      passwordHash,
      orgId: 'system',
      userId: 'admin_servient',
      permissions: [
        'admin:read', 'admin:write', 'admin:delete',
        'users:read', 'users:write', 'users:delete',
        'orgs:read', 'orgs:write', 'orgs:delete',
        'customers:read', 'customers:write', 'customers:delete',
        'system:admin', 'system:read', 'system:write'
      ],
      status: 'active',
      role: 'platform_admin',
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      isDefaultAdmin: true,
      metadata: {
        createdBy: 'system',
        source: 'default_admin_script'
      }
    };

    await users.save(adminUser);
    console.log('✅ Default admin user created successfully');
    console.log('   Username: admin@servient.com');
    console.log('   Password: admin123');
    console.log('   Role: platform_admin');

    return adminUser;

  } catch (error) {
    console.error('❌ Failed to create default admin user:', error.message);
    throw error;
  }
}

// Run the script
createDefaultAdmin()
  .then(() => {
    console.log('🎉 Default admin creation completed');
    process.exit(0);
  })
  .catch((error) => {
    console.error('💥 Default admin creation failed:', error);
    process.exit(1);
  });