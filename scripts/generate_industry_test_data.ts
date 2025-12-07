import * as fs from 'fs';
import * as path from 'path';

const OUTPUT_DIR = path.join(__dirname, '../test_data');

if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

// --- Helpers ---

function randomInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min: number, max: number, decimals: number = 2): number {
    const val = Math.random() * (max - min) + min;
    return parseFloat(val.toFixed(decimals));
}

function randomDate(start: Date, end: Date): string {
    const date = new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
    return date.toISOString().split('T')[0]; // YYYY-MM-DD
}

function randomChoice<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
}

// --- Constants ---

const WELL_COUNT = 15;
const FIELDS = ['Alpha', 'Bravo', 'Charlie'];
const FORMATIONS = ['Upper_Sand', 'Middle_Clay', 'Lower_Carbonate'];
const WELL_TYPES = ['Producer', 'Injector', 'Observation'];
const WELL_STATUS = ['Active', 'Suspended', 'Closed'];

// --- Generators ---

const wells: string[] = [];
for (let i = 1; i <= WELL_COUNT; i++) {
    wells.push(`WELL-${String(i).padStart(3, '0')}`);
}

// 1. Well Info (dropdown_filters / well_info)
function generateWellInfo() {
    const headers = [
        'id', 'dim_well_name', 'dim_field_name', 'dim_area_name', 'dim_sector_name',
        'dim_facility_major_name', 'dim_major_formation', 'dim_well_type', 'dim_well_status'
    ];
    const rows: string[] = [headers.join(',')];

    wells.forEach((well, idx) => {
        const row = [
            idx + 1,
            well,
            randomChoice(FIELDS),
            'North_Sea_Area',
            `Sector_${randomInt(1, 5)}`,
            `Platform_${randomChoice(['A', 'B', 'C'])}`,
            randomChoice(FORMATIONS),
            randomChoice(WELL_TYPES),
            randomChoice(WELL_STATUS)
        ];
        rows.push(row.join(','));
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'well_info_master.csv'), rows.join('\n'));
    console.log('Generated well_info_master.csv');
}

// 2. Monthly Production (monthly_well_split_data)
function generateMonthlyProduction() {
    const headers = [
        'dim_well_name', 'date', 'dim_field_name', 'raw_oil_rate_avg_stbd', 'raw_wtr_rate_avg_stbd',
        'raw_gas_rate_avg_mscfd', 'uptime_hrs', 'calc_whp_avg_psia'
    ];
    const rows: string[] = [headers.join(',')];

    const startDate = new Date('2023-01-01');
    const endDate = new Date('2024-12-01');

    wells.forEach(well => {
        let currentDate = new Date(startDate);
        while (currentDate <= endDate) {
            const dateStr = currentDate.toISOString().split('T')[0];
            // Simulate decline curve
            const baseRate = 1000 + Math.random() * 500;
            const decline = (currentDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24 * 365) * 0.1; // 10% annual decline
            const oilRate = Math.max(0, baseRate * (1 - decline) + randomFloat(-50, 50));
            
            const row = [
                well,
                dateStr,
                randomChoice(FIELDS),
                oilRate.toFixed(2),
                randomFloat(100, 500).toFixed(2), // Water
                randomFloat(500, 2000).toFixed(2), // Gas
                randomFloat(600, 744).toFixed(1), // Uptime (max 744 hrs/month)
                randomFloat(200, 500).toFixed(1) // WHP
            ];
            rows.push(row.join(','));

            // Next month
            currentDate.setMonth(currentDate.getMonth() + 1);
        }
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'monthly_production_2023_2024.csv'), rows.join('\n'));
    console.log('Generated monthly_production_2023_2024.csv');
}

// 3. Well Tests (well_tests)
function generateWellTests() {
    const headers = [
        'dim_well_name', 'test_date', 'test_type', 'test_qoil_stbd', 'test_qgas_mscfd', 'test_qwtr_stbd', 'whp_psia', 'choke_mm'
    ];
    const rows: string[] = [headers.join(',')];

    wells.forEach(well => {
        // 2-4 tests per year
        const numTests = randomInt(4, 8);
        for (let i = 0; i < numTests; i++) {
            const row = [
                well,
                randomDate(new Date('2023-01-01'), new Date('2024-12-31')),
                'Production Test',
                randomFloat(800, 1500),
                randomFloat(400, 1800),
                randomFloat(50, 400),
                randomFloat(250, 450),
                randomChoice([32, 48, 64])
            ];
            rows.push(row.join(','));
        }
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'well_tests_historical.csv'), rows.join('\n'));
    console.log('Generated well_tests_historical.csv');
}

// 4. Formation Tests (pta_ft)
function generateFormationTests() {
    const headers = [
        'dim_well_name', 'date', 'dim_minor_formation', 'initial_pressure_psia', 'permeability_md', 'skin_factor'
    ];
    const rows: string[] = [headers.join(',')];

    wells.forEach(well => {
        // 1 test per well usually
        const row = [
            well,
            randomDate(new Date('2022-01-01'), new Date('2023-01-01')), // Early life
            randomChoice(FORMATIONS),
            randomFloat(3000, 4500),
            randomFloat(50, 500),
            randomFloat(-2, 5)
        ];
        rows.push(row.join(','));
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'formation_tests_pta.csv'), rows.join('\n'));
    console.log('Generated formation_tests_pta.csv');
}

// 5. Well Events (well_events)
function generateWellEvents() {
    const headers = [
        'dim_well_name', 'event_date', 'event_type', 'event_details'
    ];
    const rows: string[] = [headers.join(',')];

    wells.forEach(well => {
        // Startup event
        rows.push([well, '2022-01-15', 'Startup', 'Initial well startup'].join(','));
        
        // Random intervention
        if (Math.random() > 0.5) {
            rows.push([
                well, 
                randomDate(new Date('2023-06-01'), new Date('2024-06-01')), 
                'Intervention', 
                'Wireline workover'
            ].join(','));
        }
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'well_events_log.csv'), rows.join('\n'));
    console.log('Generated well_events_log.csv');
}

// Execute
generateWellInfo();
generateMonthlyProduction();
generateWellTests();
generateFormationTests();
generateWellEvents();

console.log('All test data generated successfully in /test_data');
