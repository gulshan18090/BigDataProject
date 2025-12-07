
import * as duckdb from '@duckdb/duckdb-wasm';
import { TableDef } from '../types';

// URLs for DuckDB WASM bundles
const JSDELIVR_BUNDLES = duckdb.getJsDelivrBundles();

let db: duckdb.AsyncDuckDB | null = null;
let conn: duckdb.AsyncDuckDBConnection | null = null;

/**
 * Initialize DuckDB WASM
 */
export const initDuckDB = async () => {
  if (db) return db;

  try {
    // Select the best bundle for the browser
    const bundle = await duckdb.selectBundle(JSDELIVR_BUNDLES);

    const worker = await duckdb.createWorker(bundle.mainWorker!);
    const logger = new duckdb.ConsoleLogger();
    
    db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
    
    conn = await db.connect();
    console.log("DuckDB Initialized");
    return db;
  } catch (e) {
    console.error("Failed to init DuckDB", e);
    throw e;
  }
};

/**
 * Register a TableDef (with its File) into DuckDB
 */
export const registerTable = async (table: TableDef) => {
  if (!db || !conn) await initDuckDB();
  if (!db || !conn) throw new Error("DB Init failed");

  if (!table.file) {
    console.warn(`Table ${table.name} has no file object. Cannot register in DuckDB.`);
    return;
  }

  try {
    // 1. Register the file in the virtual filesystem
    const text = await table.file.text();
    await db.registerFileText(table.name, text);

    // 2. Clean up existing table if present
    // We use double quotes to handle special chars (like parenthesis) in filenames
    await conn.query(`DROP TABLE IF EXISTS "${table.name}"`);

    // 3. Create the table explicitly using SQL
    // This is more robust than insertCSVFromPath for weird filenames
    // "read_csv_auto" reads from the virtual file we just registered
    await conn.query(`CREATE TABLE "${table.name}" AS SELECT * FROM read_csv_auto('${table.name}')`);
    
    console.log(`Registered table: ${table.name}`);
  } catch (e) {
    console.error(`Error registering table ${table.name}`, e);
    throw e;
  }
};

/**
 * Run a SQL query and return results as JSON
 */
export const runQuery = async (sql: string): Promise<any[]> => {
  if (!conn) {
     await initDuckDB();
     if (!conn) throw new Error("No connection");
  }

  try {
    const result = await conn!.query(sql);
    // Convert Apache Arrow result to JSON array
    return result.toArray().map((row) => row.toJSON());
  } catch (e) {
    console.error("Query Execution Error", e);
    throw e;
  }
};

/**
 * Reset the DB (drop all tables)
 */
export const resetDB = async () => {
    if(conn) {
        await conn.close();
    }
    if(db) {
        await db.terminate();
    }
    db = null;
    conn = null;
}
