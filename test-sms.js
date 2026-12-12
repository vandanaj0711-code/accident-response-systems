
const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

rl.question("Enter your Indian mobile number (10 digits): ", async (number) => {
    try {
        if (!/^[6-9]\d{9}$/.test(number)) {
            throw new Error("Enter a valid 10-digit Indian mobile number.");
        }

        const response = await fetch("https://textbelt.com/text", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
                phone: "+91" + number,
                message: "This is a test SMS from my student project. SMS integration is being tested.",
                key: "textbelt"
            })
        });

        const result = await response.json();

        console.log("\nTextbelt response:");
        console.log(result);

        if (result.success) {
            console.log("\nSMS request successful!");
        } else {
            console.log("\nSMS was not sent:", result.error);
        }

    } catch (error) {
        console.log("Error:", error.message);
    }

    rl.close();
});
