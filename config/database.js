
const mysql = require("mysql2");

const port = Number(process.env.DB_PORT || 3306);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("DB_PORT must be an integer between 1 and 65535.");
}

const db = mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "accident_response_system",
    ...(process.env.DB_SSL === "true"
        ? { ssl: { rejectUnauthorized: true } }
        : {})
});

db.connect((err) => {
    if (err) {
        console.error("Database connection failed:", err.message);
    } else {
        console.log("MySQL Database Connected Successfully!");
    }
});

module.exports = db;
