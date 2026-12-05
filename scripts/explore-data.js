#!/usr/bin/env node
/**
 * Explore Healthcare Data
 * Interactive script to query and analyze the graph
 *
 * Run: node scripts/explore-data.js
 */

import { CosmosGraphService } from '../src/database/CosmosGraphService.js';
import { HealthcareQueries } from '../src/healthcare/analytics/HealthcareQueries.js';
import dotenv from 'dotenv';

dotenv.config();

async function exploreData() {
  console.log('='.repeat(70));
  console.log('Metalligent Healthcare - Data Explorer');
  console.log('='.repeat(70));

  const graphService = new CosmosGraphService();
  let queries;

  try {
    console.log('\nConnecting to Cosmos DB...');
    await graphService.initialize();
    queries = new HealthcareQueries(graphService);
    console.log('Connected!\n');

    // ============================================
    // 1. GRAPH OVERVIEW
    // ============================================
    console.log('1. GRAPH OVERVIEW');
    console.log('-'.repeat(50));

    const stats = await queries.getGraphStats();
    console.log('\nVertex Counts:');
    for (const [label, count] of Object.entries(stats.vertices || {})) {
      console.log(`  ${label.padEnd(15)} ${count}`);
    }

    console.log('\nEdge Counts:');
    for (const [label, count] of Object.entries(stats.edges || {})) {
      console.log(`  ${label.padEnd(20)} ${count}`);
    }

    if (stats.dateRange) {
      console.log(`\nEncounter Date Range: ${stats.dateRange.earliest} to ${stats.dateRange.latest}`);
      console.log(`Total Encounters: ${stats.dateRange.total}`);
    }

    // ============================================
    // 2. DISEASE PREVALENCE
    // ============================================
    console.log('\n\n2. DISEASE PREVALENCE (Active Diagnoses)');
    console.log('-'.repeat(50));

    const prevalence = await queries.getDiseasePrevalence();
    if (prevalence[0]) {
      const sorted = Object.entries(prevalence[0])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

      for (const [icd, count] of sorted) {
        console.log(`  ${icd.padEnd(10)} ${count} patients`);
      }
    }

    // ============================================
    // 3. MEDICATION UTILIZATION
    // ============================================
    console.log('\n\n3. TOP MEDICATIONS (Active)');
    console.log('-'.repeat(50));

    const medications = await queries.getMedicationUtilization();
    if (medications[0]) {
      const sorted = Object.entries(medications[0])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

      for (const [med, count] of sorted) {
        console.log(`  ${med.padEnd(20)} ${count} prescriptions`);
      }
    }

    // ============================================
    // 4. MULTI-MORBID PATIENTS
    // ============================================
    console.log('\n\n4. COMPLEX PATIENTS (3+ Active Conditions)');
    console.log('-'.repeat(50));

    const complex = await queries.getMultiMorbidPatients(3);
    console.log(`Found ${complex.length} patients with 3+ conditions\n`);

    for (const p of complex.slice(0, 5)) {
      const patient = p.patient || {};
      const name = `${patient.firstName?.[0] || ''} ${patient.lastName?.[0] || ''}`;
      console.log(`  ${name.padEnd(25)} ${p.conditionCount} conditions`);
      if (p.conditions) {
        console.log(`    Conditions: ${p.conditions.slice(0, 3).join(', ')}${p.conditions.length > 3 ? '...' : ''}`);
      }
    }

    // ============================================
    // 5. CARE GAPS
    // ============================================
    console.log('\n\n5. CARE GAPS (No visit in 12+ months with active conditions)');
    console.log('-'.repeat(50));

    const careGaps = await queries.findCareGaps(12);
    console.log(`Found ${careGaps.length} patients needing outreach\n`);

    for (const p of careGaps.slice(0, 5)) {
      const patient = p.patient || {};
      const name = `${patient.firstName?.[0] || ''} ${patient.lastName?.[0] || ''}`;
      console.log(`  ${name.padEnd(25)} Last visit: ${p.lastVisit || 'Unknown'}  Conditions: ${p.activeConditions}`);
    }

    // ============================================
    // 6. CRITICAL LAB RESULTS
    // ============================================
    console.log('\n\n6. RECENT CRITICAL LAB VALUES');
    console.log('-'.repeat(50));

    const criticalLabs = await queries.getCriticalLabResults();
    console.log(`Found ${criticalLabs.length} critical results\n`);

    for (const result of criticalLabs.slice(0, 5)) {
      const lab = result.lab || {};
      const patient = result.patient || {};
      console.log(`  ${lab.testName?.[0] || 'Unknown'}: ${lab.value?.[0]} ${lab.unit?.[0]} (${lab.status?.[0]})`);
      console.log(`    Patient: ${patient.firstName?.[0] || ''} ${patient.lastName?.[0] || ''}`);
      console.log(`    Date: ${lab.resultDate?.[0] || 'Unknown'}`);
    }

    // ============================================
    // 7. PROVIDER STATISTICS
    // ============================================
    console.log('\n\n7. PROVIDER PANEL SIZES');
    console.log('-'.repeat(50));

    const providers = await queries.getProviderPanelStats();
    for (const p of providers.slice(0, 8)) {
      const prov = p.provider || {};
      const name = `${prov.firstName?.[0] || ''} ${prov.lastName?.[0] || ''}, ${prov.credentials?.[0] || ''}`;
      console.log(`  ${name.padEnd(30)} ${p.patientCount || 0} patients, ${p.encounterCount || 0} encounters`);
    }

    // ============================================
    // 8. ENCOUNTER TRENDS
    // ============================================
    console.log('\n\n8. ENCOUNTER TRENDS (2024)');
    console.log('-'.repeat(50));

    const trends = await queries.getEncounterTrends(2024);
    if (trends[0]) {
      const months = Object.entries(trends[0]).sort((a, b) => a[0].localeCompare(b[0]));
      for (const [month, count] of months) {
        const bar = '█'.repeat(Math.min(Math.floor(count / 5), 40));
        console.log(`  ${month}  ${bar} ${count}`);
      }
    }

    // ============================================
    // 9. SAMPLE PATIENT SUMMARY
    // ============================================
    console.log('\n\n9. SAMPLE PATIENT SUMMARY');
    console.log('-'.repeat(50));

    // Get a random patient
    const [samplePatient] = await graphService.client.query(
      `g.V().hasLabel('Patient').limit(1).values('id')`
    );

    if (samplePatient) {
      const summary = await queries.getPatientSummary(samplePatient);
      const patient = summary.patient || {};

      console.log(`\nPatient: ${patient.firstName?.[0] || ''} ${patient.lastName?.[0] || ''}`);
      console.log(`MRN: ${patient.patientId?.[0] || 'Unknown'}`);
      console.log(`DOB: ${patient.dateOfBirth?.[0] || 'Unknown'}`);
      console.log(`Gender: ${patient.gender?.[0] || 'Unknown'}`);

      console.log(`\nAllergies: ${summary.allergies?.length || 0}`);
      for (const a of summary.allergies || []) {
        console.log(`  - ${a.allergen?.[0]} (${a.severity?.[0]})`);
      }

      console.log(`\nActive Conditions: ${summary.activeConditions?.length || 0}`);
      for (const d of (summary.activeConditions || []).slice(0, 5)) {
        console.log(`  - ${d.icdCode?.[0]}: ${d.description?.[0]}`);
      }

      console.log(`\nActive Medications: ${summary.activeMedications?.length || 0}`);
      for (const m of (summary.activeMedications || []).slice(0, 5)) {
        console.log(`  - ${m.name?.[0]} (${m.frequency?.[0]})`);
      }

      console.log(`\nRecent Encounters: ${summary.recentEncounters?.length || 0}`);
      for (const e of (summary.recentEncounters || []).slice(0, 3)) {
        console.log(`  - ${e.admitDate?.[0]}: ${e.chiefComplaint?.[0]}`);
      }
    }

  } catch (error) {
    console.error('\nError:', error.message);
    if (error.code === 'ECONNREFUSED') {
      console.log('\nMake sure the Cosmos DB Emulator is running!');
      console.log('Then run: node scripts/generate-synthetic-data.js');
    }
  } finally {
    await graphService.close();
  }

  console.log('\n' + '='.repeat(70));
  console.log('Exploration complete!');
  console.log('='.repeat(70));
}

exploreData().catch(console.error);
