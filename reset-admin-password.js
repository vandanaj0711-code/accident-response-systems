
require("dotenv").config();

const db = require("./config/database");
const bcrypt = require("bcrypt");
const readline = require("readline/promises");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

async function resetAdminPassword() {
    try {
        const phone = await rl.question("Enter admin mobile number: ");
        const newPassword = await rl.question("Enter your new password: ");

        if (newPassword.length < 8) {
            console.log("Password must contain at least 8 characters.");
            return;
        }

        const [users] = await db.promise().execute(
            "SELECT user_id, role FROM users WHERE mobile_number = ?",
            [phone.trim()]
        );

        if (users.length === 0) {
            console.log("No account found with this mobile number.");
            return;
        }

        if (users[0].role !== "admin") {
            console.log("This account is not an admin account.");
            return;
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await db.promise().execute(
            "UPDATE users SET password_hash = ? WHERE user_id = ?",
            [hashedPassword, users[0].user_id]
        );

        console.log("Admin password reset successfully!");

    } catch (error) {
        console.error("Password reset failed:", error.message);
    } finally {
        rl.close();
        db.end();
    }
}

resetAdminPassword();
