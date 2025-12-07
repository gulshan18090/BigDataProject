/**
 * Test Script: Verify World Data Schemas
 * 
 * Run with: node scripts/test-world-schemas.js
 */

import { schemaRegistry } from '../services/schemaRegistry.js';

console.log('🧪 Testing World Data Schema Integration...\n');

// Test 1: Check if schemas are loaded
console.log('Test 1: Schema Loading');
const allSchemas = schemaRegistry.getSchemas();
const schemaIds = Object.keys(allSchemas);
console.log(`✅ Total schemas loaded: ${schemaIds.length}`);

// Check for world data schemas
const worldSchemas = [
  'country_master',
  'happiness_index', 
  'life_expectancy',
  'world_energy',
  'population_stats',
  'education_stats'
];

worldSchemas.forEach(id => {
  if (allSchemas[id]) {
    console.log(`✅ ${id}: Found`);
  } else {
    console.log(`❌ ${id}: Missing!`);
  }
});

// Test 2: Test alias matching for happiness data
console.log('\nTest 2: Alias Matching (Happiness Data)');
const happinessColumns = [
  'Country',
  'Region',
  'Happiness Rank',
  'Happiness Score',
  'Economy (GDP per Capita)',
  'Family',
  'Health (Life Expectancy)',
  'Freedom',
  'Trust (Government Corruption)',
  'Generosity',
  'Dystopia Residual'
];

happinessColumns.forEach(col => {
  const matches = schemaRegistry.findByAlias(col);
  if (matches.length > 0) {
    console.log(`✅ "${col}" → ${matches[0].schemaId}.${matches[0].columnName}`);
  } else {
    console.log(`⚠️  "${col}" → No match found`);
  }
});

// Test 3: Test alias matching for life expectancy
console.log('\nTest 3: Alias Matching (Life Expectancy)');
const lifeExpectancyColumns = [
  'Country',
  'Year',
  'Life expectancy ',  // Note trailing space
  'Adult Mortality',
  'infant deaths',
  'Alcohol',
  'BMI',
  'Hepatitis B',
  'Population',
  'GDP'
];

lifeExpectancyColumns.forEach(col => {
  const matches = schemaRegistry.findByAlias(col);
  if (matches.length > 0) {
    console.log(`✅ "${col}" → ${matches[0].schemaId}.${matches[0].columnName}`);
  } else {
    console.log(`⚠️  "${col}" → No match found`);
  }
});

// Test 4: Test alias matching for energy data
console.log('\nTest 4: Alias Matching (Energy Data)');
const energyColumns = [
  'country',
  'year',
  'coal_consumption',
  'gas_consumption',
  'oil_consumption',
  'solar_consumption',
  'renewables_consumption',
  'greenhouse_gas_emissions'
];

energyColumns.forEach(col => {
  const matches = schemaRegistry.findByAlias(col);
  if (matches.length > 0) {
    console.log(`✅ "${col}" → ${matches[0].schemaId}.${matches[0].columnName}`);
  } else {
    console.log(`⚠️  "${col}" → No match found`);
  }
});

// Test 5: Schema details
console.log('\nTest 5: Schema Details');
const happinessSchema = allSchemas['happiness_index'];
if (happinessSchema) {
  console.log(`✅ happiness_index:`);
  console.log(`   Name: ${happinessSchema.name}`);
  console.log(`   Domain: ${happinessSchema.domain}`);
  console.log(`   Grain: ${happinessSchema.grain}`);
  console.log(`   Columns: ${Object.keys(happinessSchema.columns).length}`);
  console.log(`   Primary Keys: ${happinessSchema.primaryKeys?.join(', ')}`);
}

console.log('\n✅ All tests complete!');
console.log('\n📊 Summary:');
console.log(`   - Total schemas: ${schemaIds.length}`);
console.log(`   - World data schemas: ${worldSchemas.filter(id => allSchemas[id]).length}/${worldSchemas.length}`);
console.log(`   - Oil & gas schemas: ${schemaIds.length - worldSchemas.filter(id => allSchemas[id]).length}`);
