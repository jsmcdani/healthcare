// BACKUP of broken enrichWorkflowsWithFieldUpdates before reverting to working version
// Created: 2025-10-06
// This version fetches ALL metadata via connection.metadata.list + read
// Problem: Inefficient, fetches everything instead of what's needed
