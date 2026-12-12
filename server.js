const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./config/database");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const crypto = require("crypto");
const twilio = require("twilio");

const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID;
const twilioApiKey = process.env.TWILIO_API_KEY;
const twilioApiSecret = process.env.TWILIO_API_SECRET;
const twilioPhoneNumber = process.env.TWILIO_PHONE_NUMBER;
const twilioClient = twilioAccountSid &&
    twilioAccountSid.startsWith("AC") &&
    twilioApiKey &&
    twilioApiSecret &&
    twilioPhoneNumber
    ? twilio(twilioApiKey, twilioApiSecret, {
        accountSid: twilioAccountSid
    })
    : null;

if (!twilioClient) {
    console.warn("Twilio SMS is disabled until valid TWILIO_* settings are configured.");
}

async function sendAccidentSMS(phoneNumber, accidentDetails) {
    if (!twilioClient) {
        console.error("SMS was not sent because Twilio is not configured.");
        return false;
    }

    try {
        const message = await twilioClient.messages.create({
            body: `Accident Alert! An accident has been reported.
Location: ${accidentDetails.location}
Injured People: ${accidentDetails.injuredCount}
Please contact the injured person immediately.`,
            from: process.env.TWILIO_PHONE_NUMBER,
            to: phoneNumber
        });

        console.log("SMS sent successfully:", message.sid);
        return true;

    } catch (error) {
        console.error("SMS sending failed:", error.message);
        return false;
    }
}
const app = express();
app.get("/api/ping", (req, res) => {
    console.log("PING ROUTE REACHED!");
    res.json({
        message: "CORRECT SERVER IS RUNNING!",
        version: "TEST-2"
    });
});

app.use(cors());
app.use(express.json());
app.use(express.static("public"));


// Verify JWT token
function verifyToken(req, res, next) {

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Authentication token required."
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token."
        });
    }
}


// Allow only admin users
function requireAdmin(req, res, next) {

    if (!req.user || req.user.role !== "admin") {
        return res.status(403).json({
            message: "Admin access required."
        });
    }

    next();
}


// Allow only hospital accounts
function verifyHospitalToken(req, res, next) {

    if (!req.user || req.user.role !== "hospital") {
        return res.status(403).json({
            message: "Hospital access required."
        });
    }

    next();
}



app.get("/api", (req, res) => {
    res.send("Accident Response System Backend is Running!");
});
app.post("/api/register", async (req, res) => {
    const {
        name,
        phone,
        email,
        password,
        contactName,
        contactPhone
    } = req.body;

    // Check required fields
    if (!name || !phone || !password || !contactName || !contactPhone) {
        return res.status(400).json({
            message: "Please fill in all required fields."
        });
    }

    // Validate Indian mobile numbers
    const mobilePattern = /^[6-9][0-9]{9}$/;

    if (!mobilePattern.test(phone) || !mobilePattern.test(contactPhone)) {
        return res.status(400).json({
            message: "Please enter valid 10-digit mobile numbers."
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            message: "Password must contain at least 8 characters."
        });
    }

    let connection = db.promise();

    try {
        // Securely hash the password
        const hashedPassword = await bcrypt.hash(password, 10);
        // Generate a unique QR token
// Generate a unique QR token
const qrToken = crypto.randomBytes(32).toString("hex");

// Securely hash the token before storing it
const qrTokenHash = crypto
    .createHash("sha256")
    .update(qrToken)
    .digest("hex");

// Generate QR code image using the original token
const qrCode = await QRCode.toDataURL(qrToken);

        // Start database transaction
        await connection.beginTransaction();

        // Save user details
      const [userResult] = await connection.execute(
    `INSERT INTO users
    (full_name, mobile_number, email, password_hash, qr_token)
    VALUES (?, ?, ?, ?, ?)`,
    [
        name.trim(),
        phone,
        email ? email.trim() : null,
        hashedPassword,
        qrTokenHash
    ]
);
        // Save emergency contact
        await connection.execute(
            `INSERT INTO emergency_contacts
            (user_id, contact_name, contact_number)
            VALUES (?, ?, ?)`,
            [
                userResult.insertId,
                contactName.trim(),
                contactPhone
            ]
        );

        // Save both records together
        await connection.commit();

        res.status(201).json({
    message: "Registration successful!",
    qrCode: qrCode
});

    } catch (error) {
        await connection.rollback();

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                message: "This mobile number is already registered."
            });
        }

        console.error("Registration error:", error.message);

        res.status(500).json({
            message: "Registration failed. Please try again."
        });
    }
});


app.post("/api/login", async (req, res) => {
    const { phone, password } = req.body;

    if (!phone || !password) {
        return res.status(400).json({
            message: "Please enter your mobile number and password."
        });
    }

    try {
        // Find user details including role
        const [users] = await db.promise().execute(
            `SELECT user_id, full_name, password_hash, role
             FROM users
             WHERE mobile_number = ?`,
            [phone]
        );

        if (users.length === 0) {
            return res.status(401).json({
                message: "Invalid mobile number or password."
            });
        }

        const user = users[0];

        // Verify password
        const passwordMatch = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid mobile number or password."
            });
        }
        const token = jwt.sign(
    {
        user_id: user.user_id,
        role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: "2h" }
);

       res.status(200).json({
    message: "Login successful!",
    token: token,
    user: {
        user_id: user.user_id,
        full_name: user.full_name,
        role: user.role
    }
});

    } catch (error) {
        console.error("Login error:", error.message);

        res.status(500).json({
            message: "Login failed. Please try again."
        });
    }
});



app.post("/api/accidents", async (req, res) => {

    const {
        reporterName,
        reporterNumber,
        qrToken,
        latitude,
        longitude,
        locationText,
        injuredCount,
        description
    } = req.body;

    const mobilePattern = /^[6-9][0-9]{9}$/;

    if (!reporterName || !reporterNumber || injuredCount === undefined) {
        return res.status(400).json({
            message: "Please fill in all required fields."
        });
    }

    if (!mobilePattern.test(reporterNumber)) {
        return res.status(400).json({
            message: "Please enter a valid 10-digit mobile number."
        });
    }

    const injured = Number(injuredCount);

    if (!Number.isInteger(injured) || injured < 0) {
        return res.status(400).json({
            message: "Please enter a valid number of injured people."
        });
    }

    const lat = latitude === "" || latitude == null
        ? null : Number(latitude);

    const lng = longitude === "" || longitude == null
        ? null : Number(longitude);

    if (
        (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
        (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))
    ) {
        return res.status(400).json({
            message: "Please enter valid latitude and longitude values."
        });
    }

    try {

        // Identify injured person using the scanned QR token
        let victimUserId = null;

        if (qrToken) {

            if (
                typeof qrToken !== "string" ||
                !/^[a-f0-9]{64}$/i.test(qrToken)
            ) {
                return res.status(400).json({
                    message: "Invalid QR token."
                });
            }

            const qrTokenHash = crypto
                .createHash("sha256")
                .update(qrToken)
                .digest("hex");

            const [users] = await db.promise().execute(
                `SELECT user_id
                 FROM users
                 WHERE qr_token = ?`,
                [qrTokenHash]
            );

            if (users.length === 0) {
                return res.status(404).json({
                    message: "Injured person's QR code could not be verified."
                });
            }

            victimUserId = users[0].user_id;
        }

        // Save accident and injured person's ID
        const [result] = await db.promise().execute(
            `INSERT INTO accidents
            (reporter_name, reporter_number, victim_user_id,
             latitude, longitude, location_text,
             injured_count, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                reporterName.trim(),
                reporterNumber,
                victimUserId,
                lat,
                lng,
                locationText || null,
                injured,
                description || null
            ]
        );
        let smsStatus = "not_sent";

if (victimUserId) {
    const [contacts] = await db.promise().execute(
        `SELECT contact_number
         FROM emergency_contacts
         WHERE user_id = ?
         LIMIT 1`,
        [victimUserId]
    );

    if (contacts.length > 0) {
        let familyNumber = contacts[0].contact_number;

        // Add India's country code for Twilio
        if (/^[6-9][0-9]{9}$/.test(familyNumber)) {
            familyNumber = "+91" + familyNumber;
        }

        const smsSent = await sendAccidentSMS(familyNumber, {
            location: locationText || "Location not available",
            injuredCount: injured
        });

        smsStatus = smsSent ? "sent" : "failed";
    } else {
        smsStatus = "no_emergency_contact";
    }
}

      res.status(201).json({
    message: "Accident report submitted successfully!",
    accident_id: result.insertId,
    victim_user_id: victimUserId,
    smsStatus: smsStatus
});

    } catch (error) {

        console.error("Accident report error:", error.message);

        res.status(500).json({
            message: "Failed to submit accident report."
        });

    }

});

// GET all accident reports

app.get("/api/accidents", async (req, res) => {
    console.log("GET ACCIDENT REPORTS ROUTE REACHED");
    console.log("UPDATED LATITUDE LONGITUDE API IS RUNNING");

    try {

const [reports] = await db.promise().execute(
    `SELECT accident_id, reporter_name, reporter_number,
            latitude, longitude, location_text,
            injured_count, description
     FROM accidents
     ORDER BY accident_id DESC`
);


        console.log("Reports found:", reports.length);

        res.status(200).json(reports);

    } catch (error) {
        console.error("Fetch accident reports error:", error);

        res.status(500).json({
            message: "Failed to fetch accident reports.",
            error: error.message
        });
    }
});


// Register a new hospital (Admin only)
app.post("/api/hospitals", verifyToken, requireAdmin, async (req, res) => {

    const {
        hospitalName,
        hospitalType,
        contactNumber,
        email,
        address,
        latitude,
        longitude,
        availableBeds,
        ambulanceAvailable
    } = req.body;

    if (!hospitalName || !contactNumber || !address ||
        latitude === undefined || longitude === undefined) {
        return res.status(400).json({
            message: "Please provide all required hospital details."
        });
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    const beds = Number(availableBeds ?? 0);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180 ||
        !Number.isInteger(beds) || beds < 0) {
        return res.status(400).json({
            message: "Invalid hospital location or bed count."
        });
    }

    try {
        const [result] = await db.promise().execute(
            `INSERT INTO hospitals
            (hospital_name, hospital_type, contact_number,
             email, address, latitude, longitude,
             available_beds, ambulance_available)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                hospitalName.trim(),
                hospitalType || null,
                contactNumber,
                email || null,
                address.trim(),
                lat,
                lng,
                beds,
                ambulanceAvailable === true
            ]
        );

        res.status(201).json({
            message: "Hospital registered successfully!",
            hospital_id: result.insertId
        });

    } catch (error) {
        console.error("Hospital registration error:", error.message);

        res.status(500).json({
            message: "Failed to register hospital."
        });
    }
});


// Find nearby hospitals
app.get("/api/hospitals/nearby", async (req, res) => {

    const lat = Number(req.query.latitude);
    const lng = Number(req.query.longitude);
    const radius = Number(req.query.radius || 20);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180 ||
        !Number.isFinite(radius) || radius <= 0 || radius > 100) {
        return res.status(400).json({
            message: "Please provide valid coordinates and radius."
        });

    }

    try {
        const [hospitals] = await db.promise().execute(
            `SELECT
                hospital_id,
                hospital_name,
                hospital_type,
                contact_number,
                address,
                latitude,
                longitude,
                available_beds,
                ambulance_available,
                (
                    6371 * ACOS(
                        LEAST(1, GREATEST(-1,
                            COS(RADIANS(?)) *
                            COS(RADIANS(latitude)) *
                            COS(RADIANS(longitude) - RADIANS(?)) +
                            SIN(RADIANS(?)) *
                            SIN(RADIANS(latitude))
                        ))
                    )
                ) AS distance_km
            FROM hospitals
            WHERE is_active = TRUE
            AND latitude IS NOT NULL
            AND longitude IS NOT NULL
            HAVING distance_km <= ?
            ORDER BY distance_km ASC`,
            [lat, lng, lat, radius]
        );

        res.status(200).json({
            message: "Nearby hospitals fetched successfully.",
            count: hospitals.length,
            hospitals
        });

    } catch (error) {
        console.error("Nearby hospital error:", error.message);

        res.status(500).json({
            message: "Failed to find nearby hospitals."
        });
    }
});

// Send emergency medical request to a hospital
app.post("/api/hospital-requests", verifyToken, async (req, res) => {

    const { accidentId, hospitalId, requestMessage } = req.body;

    if (!Number.isInteger(accidentId) || accidentId <= 0 ||
        !Number.isInteger(hospitalId) || hospitalId <= 0) {
        return res.status(400).json({
            message: "Valid Accident ID and Hospital ID are required."
        });
    }

    try {
        const [accidents] = await db.promise().execute(
            `SELECT accident_id FROM accidents WHERE accident_id = ?`,
            [accidentId]
        );

        if (accidents.length === 0) {
            return res.status(404).json({
                message: "Accident report not found."
            });
        }

        const [hospitals] = await db.promise().execute(
            `SELECT hospital_id FROM hospitals
             WHERE hospital_id = ? AND is_active = TRUE`,
            [hospitalId]
        );

        if (hospitals.length === 0) {
            return res.status(404).json({
                message: "Hospital not found or inactive."
            });
        }

        const [result] = await db.promise().execute(
            `INSERT INTO hospital_requests
            (accident_id, hospital_id, observer_user_id, request_message)
            VALUES (?, ?, ?, ?)`,
            [
                accidentId,
                hospitalId,
                req.user.user_id,
                requestMessage || null
            ]
        );

        res.status(201).json({
            message: "Emergency medical request submitted successfully!",
            request_id: result.insertId,
            request_status: "Pending"
        });

    } catch (error) {
        console.error("Hospital request error:", error);

        res.status(500).json({
            message: "Failed to submit emergency request.",
            error: error.message
        });
    }
});

// GET all emergency hospital requests

app.get(
    "/api/hospital-requests",
    verifyToken,
    verifyHospitalToken,
    async (req, res) => {

        try {

            const [requests] = await db.promise().execute(
                `SELECT
                    request_id,
                    accident_id,
                    hospital_id,
                    observer_user_id,
                    request_message,
                    request_status,
                    requested_at,
                    responded_at
                 FROM hospital_requests
                 WHERE hospital_id = ?
                 ORDER BY request_id DESC`,
                [req.user.hospital_id]
            );

            res.status(200).json({
                message: "Hospital requests fetched successfully.",
                requests: requests
            });

        } catch (error) {

            console.error("Fetch hospital requests error:", error);

            res.status(500).json({
                message: "Failed to fetch hospital requests."
            });

        }
    }
);


 // HOSPITAL LOGIN API
app.post("/api/hospital-login", async (req, res) => {

    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({
            message: "Please enter username and password."
        });
    }

    try {
        const [hospitals] = await db.promise().execute(
            `SELECT hospital_id, hospital_name,
                    login_username, password_hash, is_active
             FROM hospitals
             WHERE login_username = ?`,
            [username.trim()]
        );

        if (hospitals.length === 0) {
            return res.status(401).json({
                message: "Invalid username or password."
            });
        }

        const hospital = hospitals[0];

        if (!hospital.is_active) {
            return res.status(403).json({
                message: "Hospital account is inactive."
            });
        }

        const passwordMatch = await bcrypt.compare(
            password,
            hospital.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid username or password."
            });
        }

        const token = jwt.sign(
            {
                hospital_id: hospital.hospital_id,
                role: "hospital"
            },
            process.env.JWT_SECRET,
            { expiresIn: "2h" }
        );

        res.status(200).json({
            message: "Hospital login successful!",
            token: token,
            hospital: {
                hospital_id: hospital.hospital_id,
                hospital_name: hospital.hospital_name
            }
        });

    } catch (error) {
        console.error("Hospital login error:", error);

        res.status(500).json({
            message: "Hospital login failed."
        });
    }
});

// Hospital accepts or rejects an emergency request

// Hospital updates emergency request status
app.put(
    "/api/hospital-requests/:requestId",
    verifyToken,
    verifyHospitalToken,
    async (req, res) => {

        const requestId = Number(req.params.requestId);
        const { status } = req.body;

        const allowedTransitions = {
            "Pending": ["Accepted", "Rejected"],
            "Accepted": ["Ambulance Dispatched"],
            "Ambulance Dispatched": ["Completed"]
        };

        if (!Number.isInteger(requestId) || requestId <= 0) {
            return res.status(400).json({
                message: "Invalid request ID."
            });
        }

        try {
            // Find request belonging to this hospital
            const [requests] = await db.promise().execute(
                `SELECT request_status
                 FROM hospital_requests
                 WHERE request_id = ?
                 AND hospital_id = ?`,
                [requestId, req.user.hospital_id]
            );

            if (requests.length === 0) {
                return res.status(404).json({
                    message: "Request not found."
                });
            }

            const currentStatus = requests[0].request_status;

            // Check whether this status change is allowed
            if (
                !allowedTransitions[currentStatus] ||
                !allowedTransitions[currentStatus].includes(status)
            ) {
                return res.status(400).json({
                    message: "This status update is not allowed."
                });
            }

            // Update request status
            const [result] = await db.promise().execute(
                `UPDATE hospital_requests
                 SET request_status = ?,
                     responded_at = CURRENT_TIMESTAMP
                 WHERE request_id = ?
                 AND hospital_id = ?
                 AND request_status = ?`,
                [
                    status,
                    requestId,
                    req.user.hospital_id,
                    currentStatus
                ]
            );

            if (result.affectedRows === 0) {
                return res.status(409).json({
                    message: "Request status changed. Please refresh."
                });
            }

            res.status(200).json({
                message: "Emergency request updated to " + status + " successfully!",
                status: status
            });

        } catch (error) {
            console.error("Update hospital request error:", error);

            res.status(500).json({
                message: "Failed to update emergency request."
            });
        }
    }
);


// Observer views their own hospital requests
app.get("/api/my-hospital-requests", verifyToken, async (req, res) => {

    try {

        const [requests] = await db.promise().execute(
            `SELECT
                hr.request_id,
                hr.accident_id,
                hr.request_status,
                hr.request_message,
                hr.requested_at,
                hr.responded_at,
                h.hospital_name,
                h.contact_number AS hospital_contact,
                h.address AS hospital_address,
                a.location_text,
                a.latitude,
                a.longitude,
                a.injured_count,
                a.description AS accident_description
             FROM hospital_requests hr
             JOIN hospitals h
                ON hr.hospital_id = h.hospital_id
             JOIN accidents a
                ON hr.accident_id = a.accident_id
             WHERE hr.observer_user_id = ?
             ORDER BY hr.requested_at DESC`,
            [req.user.user_id]
        );

        res.status(200).json({
            message: "Your emergency requests fetched successfully.",
            requests
        });

    } catch (error) {

        console.error("Observer request tracking error:", error);

        res.status(500).json({
            message: "Failed to fetch your emergency requests."
        });

    }

});

 // Verify injured person's QR code
app.post("/api/verify-injured-qr", async (req, res) => {

    const { qrToken } = req.body;

    if (!qrToken || typeof qrToken !== "string") {
        return res.status(400).json({
            message: "QR token is required."
        });
    }

    try {

        // Hash the scanned token before database lookup
        const qrTokenHash = crypto
            .createHash("sha256")
            .update(qrToken)
            .digest("hex");

        const [users] = await db.promise().execute(
            `SELECT
                u.user_id,
                u.full_name,
                ec.contact_name
             FROM users u
             LEFT JOIN emergency_contacts ec
                ON u.user_id = ec.user_id
             WHERE u.qr_token = ?`,
            [qrTokenHash]
        );

        if (users.length === 0) {
            return res.status(404).json({
                message: "Invalid QR code. Injured person not found."
            });
        }

        const person = users[0];

        res.status(200).json({
            message: "QR code verified successfully!",
            injuredPerson: {
                user_id: person.user_id,
                full_name: person.full_name,
                emergency_contact_available:
                    Boolean(person.contact_name)
            }
        });

    } catch (error) {

        console.error("QR verification error:", error);

        res.status(500).json({
            message: "Failed to verify QR code."
        });

    }

});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});