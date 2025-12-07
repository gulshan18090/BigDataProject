import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_DATA_DIR = path.join(__dirname, '../test_data');
const SCHEMA_PATH = path.join(__dirname, '../schemas/canonicalSchemas.json');

// Load Schemas
const canonicalSchemas = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf-8'));
const schemas = canonicalSchemas.schemas;

// Load Test Data Headers
const testFiles = fs.readdirSync(TEST_DATA_DIR).filter(f => f.endsWith('.csv'));

console.log('--- Smart Matcher Validation ---\n');

testFiles.forEach(file => {
    const content = fs.readFileSync(path.join(TEST_DATA_DIR, file), 'utf-8');
    const headers = content.split('\n')[0].split(',').map(h => h.trim());
    
    console.log(`Analyzing file: ${file}`);
    console.log(`Headers: ${headers.join(', ')}`);

    let bestMatch = { id: null, score: 0, name: '' };

    // Check against each schema
    for (const [schemaId, schema] of Object.entries(schemas)) {
        let matchCount = 0;
        let totalCols = Object.keys(schema.columns).length;
        let pkMatches = 0;
        let pkTotal = schema.primaryKeys ? schema.primaryKeys.length : 0;

        // Check column matches
        headers.forEach(header => {
            // Direct match
            if (schema.columns[header]) {
                matchCount++;
                if (schema.primaryKeys && schema.primaryKeys.includes(header)) {
                    pkMatches++;
                }
            } else {
                // Alias match (simple check)
                for (const [colName, colDef] of Object.entries(schema.columns)) {
                    if (colDef.aliases && colDef.aliases.includes(header)) {
                        matchCount++;
                        if (schema.primaryKeys && schema.primaryKeys.includes(colName)) {
                            pkMatches++;
                        }
                        break;
                    }
                }
            }
        });

        // Calculate Score (Simplified version of SmartMatcher)
        const coverage = matchCount / totalCols;
        let score = coverage * 0.6;
        if (pkTotal > 0) {
            score += (pkMatches / pkTotal) * 0.4;
        }

        // console.log(`  -> Schema: ${schema.name} (${schemaId}) | Score: ${score.toFixed(2)} | Coverage: ${matchCount}/${totalCols}`);

        if (score > bestMatch.score) {
            bestMatch = { id: schemaId, score, name: schema.name };
        }
    }

    console.log(`✅ Best Match: "${bestMatch.name}" (ID: ${bestMatch.id}) - Confidence: ${(bestMatch.score * 100).toFixed(0)}%\n`);
});

console.log('--- Validation Complete ---');
