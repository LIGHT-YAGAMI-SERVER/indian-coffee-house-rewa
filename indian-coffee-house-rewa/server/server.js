require("dotenv").config();

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const path = require("path");

const app = express();
// Render runs behind one trusted reverse proxy. This also keeps express-rate-limit proxy checks correct.
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

/* =========================================================
   ENVIRONMENT CHECK
========================================================= */

if (!JWT_SECRET) {
  console.error("ERROR: JWT_SECRET is missing in .env");
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("ERROR: DATABASE_URL is missing in .env");
  process.exit(1);
}

/* =========================================================
   SECURITY
========================================================= */

app.use(
  helmet({
    contentSecurityPolicy: false
  })
);

app.use(
  cors({
    origin: true,
    credentials: true
  })
);

app.use(
  express.json({
    limit: "1mb"
  })
);

/* =========================================================
   RATE LIMITING
========================================================= */

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too many login attempts. Please try again later."
  }
});

const reservationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too many reservation requests. Please try again later."
  }
});

const reviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too many review requests. Please try again later."
  }
});

/* =========================================================
   POSTGRESQL DATABASE
========================================================= */

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});
/* =========================================================
   DATABASE INITIALIZATION
========================================================= */

async function initializeDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS reservations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        phone VARCHAR(30) NOT NULL,
        email VARCHAR(255) NOT NULL,
        date DATE NOT NULL,
        time TIME NOT NULL,
        guests INTEGER NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        confirmed_at TIMESTAMPTZ,
        cancelled_at TIMESTAMPTZ
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS reviews (
        id SERIAL PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        rating INTEGER NOT NULL,
        review VARCHAR(500) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_reservations_date_time
      ON reservations(date, time)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_reservations_email
      ON reservations(email)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_reviews_status
      ON reviews(status)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS assistant_messages (
        id BIGSERIAL PRIMARY KEY,
        role VARCHAR(12) NOT NULL CHECK (role IN ('user','assistant')),
        message TEXT NOT NULL,
        source VARCHAR(20) NOT NULL DEFAULT 'rules',
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_assistant_messages_created
      ON assistant_messages(created_at DESC)
    `);

    // Admin-managed knowledge used by the customer-facing assistant.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS assistant_knowledge (
        id BIGSERIAL PRIMARY KEY,
        category VARCHAR(60) NOT NULL,
        title VARCHAR(160) NOT NULL,
        content TEXT NOT NULL,
        keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_assistant_knowledge_active
      ON assistant_knowledge(is_active, category)
    `);

    console.log("PostgreSQL database initialized.");
  } catch (error) {
    console.error("DATABASE INITIALIZATION ERROR:", error);
    process.exit(1);
  }
}

/* =========================================================
   DATABASE CONNECTION TEST
========================================================= */

pool.on("error", (error) => {
  console.error("POSTGRES POOL ERROR:", error);
});

/* =========================================================
   EMAIL TRANSPORTER
========================================================= */

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",

  port: Number(
    process.env.SMTP_PORT || 465
  ),

  secure:
    String(process.env.SMTP_SECURE) === "true",

  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

/* =========================================================
   EMAIL CONFIG CHECK
========================================================= */

if (
  !process.env.SMTP_USER ||
  !process.env.SMTP_PASS
) {
  console.warn(
    "WARNING: SMTP_USER or SMTP_PASS is missing."
  );
}

/* =========================================================
   HTML ESCAPE
========================================================= */

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) => {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[char];
    }
  );
}

/* =========================================================
   SEND ADMIN RESERVATION EMAIL
========================================================= */

async function sendAdminNewReservationEmail(
  reservation
) {
  const subject =
    `New Reservation — ${reservation.name} — ${reservation.date}`;

  const html = `
    <div style="
      font-family: Arial, sans-serif;
      max-width: 600px;
      margin: auto;
      color: #2b1b14;
    ">

      <h2 style="color:#342219;">
        New Table Reservation
      </h2>

      <p>
        A new reservation has been submitted
        through the Indian Coffee House Rewa website.
      </p>

      <hr>

      <p>
        <strong>Customer:</strong>
        ${escapeHtml(reservation.name)}
      </p>

      <p>
        <strong>Phone:</strong>
        ${escapeHtml(reservation.phone)}
      </p>

      <p>
        <strong>Email:</strong>
        ${escapeHtml(reservation.email)}
      </p>

      <p>
        <strong>Date:</strong>
        ${escapeHtml(reservation.date)}
      </p>

      <p>
        <strong>Time:</strong>
        ${escapeHtml(reservation.time)}
      </p>

      <p>
        <strong>Guests:</strong>
        ${reservation.guests}
      </p>

      <p>
        <strong>Status:</strong>
        Pending
      </p>

      <hr>

      <p>
        Open the restaurant admin dashboard
        to confirm or cancel this reservation.
      </p>

    </div>
  `;

  await transporter.sendMail({
    from:
      `"Indian Coffee House Rewa" <${process.env.SMTP_USER}>`,

    to:
      process.env.ADMIN_EMAIL,

    subject,
    html
  });
}

/* =========================================================
   SEND CUSTOMER STATUS EMAIL
========================================================= */

async function sendCustomerStatusEmail(
  reservation
) {
  let subject;
  let heading;
  let message;
  let color;

  if (reservation.status === "confirmed") {
    subject =
      "Your Indian Coffee House reservation is confirmed";

    heading =
      "Reservation Confirmed ✓";

    message =
      "Great news! Your table reservation has been confirmed.";

    color = "#56724e";
  } else if (
    reservation.status === "cancelled"
  ) {
    subject =
      "Update regarding your Indian Coffee House reservation";

    heading =
      "Reservation Cancelled";

    message =
      "Unfortunately, your table reservation has been cancelled. Please contact the restaurant if you need assistance.";

    color = "#8b3b2f";
  } else {
    return;
  }

  const html = `
    <div style="
      font-family: Arial, sans-serif;
      max-width: 600px;
      margin: auto;
      color: #2b1b14;
    ">

      <div style="
        background:#342219;
        color:white;
        padding:25px;
        text-align:center;
      ">

        <h1 style="margin:0;">
          INDIAN COFFEE HOUSE
        </h1>

        <p style="
          margin:8px 0 0;
          color:#d9b783;
        ">
          REWA • MADHYA PRADESH
        </p>

      </div>

      <div style="padding:30px;">

        <h2 style="color:${color};">
          ${heading}
        </h2>

        <p>
          Hello ${escapeHtml(reservation.name)},
        </p>

        <p>
          ${message}
        </p>

        <div style="
          background:#f5eee4;
          padding:20px;
          margin:25px 0;
          border-left:4px solid ${color};
        ">

          <p>
            <strong>Date:</strong>
            ${escapeHtml(reservation.date)}
          </p>

          <p>
            <strong>Time:</strong>
            ${escapeHtml(reservation.time)}
          </p>

          <p>
            <strong>Guests:</strong>
            ${reservation.guests}
          </p>

        </div>

        <p>
          Indian Coffee House<br>
          Rewa, Madhya Pradesh
        </p>

      </div>

    </div>
  `;

  await transporter.sendMail({
    from:
      `"Indian Coffee House Rewa" <${process.env.SMTP_USER}>`,

    to: reservation.email,

    subject,
    html
  });
}

/* =========================================================
   RESERVATION VALIDATION
========================================================= */

function validateReservation(data) {
  const {
    name,
    phone,
    email,
    date,
    time,
    guests
  } = data;

  /* NAME */

  if (
    typeof name !== "string" ||
    name.trim().length < 2 ||
    name.trim().length > 80
  ) {
    return "Please enter a valid name.";
  }

  /* PHONE */

  const cleanPhone =
    String(phone || "")
      .replace(/[\s-]/g, "");

  const phoneRegex =
    /^(?:\+91|91)?[6-9]\d{9}$/;

  if (!phoneRegex.test(cleanPhone)) {
    return "Please enter a valid Indian phone number.";
  }

  /* EMAIL */

  const emailRegex =
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  if (
    typeof email !== "string" ||
    !emailRegex.test(email.trim())
  ) {
    return "Please enter a valid email address.";
  }

  /* DATE */

  if (!date) {
    return "Please select a reservation date.";
  }

  const selectedDate =
    new Date(`${date}T00:00:00`);

  const today =
    new Date();

  today.setHours(
    0,
    0,
    0,
    0
  );

  if (
    Number.isNaN(selectedDate.getTime()) ||
    selectedDate < today
  ) {
    return "Reservation date cannot be in the past.";
  }

  /* TIME */

  if (!time) {
    return "Please select a reservation time.";
  }

  const timeMatch =
    /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
      time
    );

  if (!timeMatch) {
    return "Please select a valid reservation time.";
  }

  const hours =
    Number(timeMatch[1]);

  const minutes =
    Number(timeMatch[2]);

  const totalMinutes =
    hours * 60 + minutes;

  const opening =
    7 * 60;

  const closing =
    23 * 60;

  if (
    totalMinutes < opening ||
    totalMinutes > closing
  ) {
    return "Reservations are available between 7:00 AM and 11:00 PM.";
  }

  /* GUESTS */

  const guestNumber =
    Number(guests);

  if (
    !Number.isInteger(guestNumber) ||
    guestNumber < 1 ||
    guestNumber > 20
  ) {
    return "Guests must be between 1 and 20.";
  }

  return null;
}

/* =========================================================
   JWT AUTHENTICATION
========================================================= */

function authenticate(
  req,
  res,
  next
) {
  const header =
    req.headers.authorization;

  if (
    !header ||
    !header.startsWith("Bearer ")
  ) {
    return res.status(401).json({
      error:
        "Authentication required."
    });
  }

  const token =
    header.substring(7);

  try {
    const decoded =
      jwt.verify(
        token,
        JWT_SECRET
      );

    if (
      decoded.role !== "admin"
    ) {
      return res.status(403).json({
        error:
          "Admin access required."
      });
    }

    req.admin =
      decoded;

    next();
  } catch (error) {
    return res.status(401).json({
      error:
        "Invalid or expired token."
    });
  }
}

/* =========================================================
   HEALTH CHECK
========================================================= */

app.get(
  "/api/health",
  async (req, res) => {
    try {
      await pool.query(
        "SELECT 1"
      );

      res.json({
        success: true,
        server: "online",
        database: "connected"
      });
    } catch (error) {
      console.error(
        "HEALTH CHECK ERROR:",
        error
      );

      res.status(500).json({
        success: false,
        server: "online",
        database: "disconnected"
      });
    }
  }
);

/* =========================================================
   ADMIN LOGIN
========================================================= */

app.post(
  "/api/login",
  loginLimiter,
  async (req, res) => {
    try {
      const {
        email,
        password
      } = req.body;

      if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        !email ||
        !password
      ) {
        return res.status(400).json({
          error:
            "Email and password are required."
        });
      }

      if (
        !process.env.ADMIN_EMAIL ||
        !process.env.ADMIN_PASSWORD_HASH
      ) {
        return res.status(500).json({
          error:
            "Admin authentication is not configured."
        });
      }

      const emailMatches =
        email.trim().toLowerCase() ===
        process.env.ADMIN_EMAIL
          .trim()
          .toLowerCase();

      if (!emailMatches) {
        return res.status(401).json({
          error:
            "Incorrect login details."
        });
      }

      const passwordMatches =
        await bcrypt.compare(
          password,
          process.env.ADMIN_PASSWORD_HASH
        );

      if (!passwordMatches) {
        return res.status(401).json({
          error:
            "Incorrect login details."
        });
      }

      const token =
        jwt.sign(
          {
            role: "admin",
            email:
              process.env.ADMIN_EMAIL
          },
          JWT_SECRET,
          {
            expiresIn: "8h"
          }
        );

      res.json({
        success: true,
        token
      });
    } catch (error) {
      console.error(
        "LOGIN ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Login failed."
      });
    }
  }
);

/* =========================================================
   CREATE RESERVATION
========================================================= */

app.post(
  "/api/reservations",
  reservationLimiter,
  async (req, res) => {
    try {
      const validationError =
        validateReservation(
          req.body
        );

      if (validationError) {
        return res.status(400).json({
          error:
            validationError
        });
      }

      const {
        name,
        phone,
        email,
        date,
        time,
        guests
      } = req.body;

      const cleanPhone =
        String(phone)
          .replace(/[\s-]/g, "");

      const cleanData = {
        name:
          name.trim(),

        phone:
          cleanPhone,

        email:
          email
            .trim()
            .toLowerCase(),

        date,

        time,

        guests:
          Number(guests)
      };

      /* DUPLICATE CHECK */

      const duplicate =
        await pool.query(
          `
          SELECT id
          FROM reservations
          WHERE
            email = $1
            AND date = $2
            AND time = $3
            AND status IN ('pending', 'confirmed')
          LIMIT 1
          `,
          [
            cleanData.email,
            cleanData.date,
            cleanData.time
          ]
        );

      if (
        duplicate.rows.length > 0
      ) {
        return res.status(409).json({
          error:
            "You already have a reservation request for this date and time."
        });
      }

      /* INSERT */

      const result =
        await pool.query(
          `
          INSERT INTO reservations
          (
            name,
            phone,
            email,
            date,
            time,
            guests,
            status
          )
          VALUES
          ($1, $2, $3, $4, $5, $6, 'pending')
          RETURNING *
          `,
          [
            cleanData.name,
            cleanData.phone,
            cleanData.email,
            cleanData.date,
            cleanData.time,
            cleanData.guests
          ]
        );

      const reservation =
        result.rows[0];

    /* RESPOND TO CUSTOMER IMMEDIATELY */

res.status(201).json({
  success: true,
  message: "Reservation request received.",
  reservation: {
    id: reservation.id,
    status: reservation.status
  }
});

/* SEND ADMIN EMAIL IN BACKGROUND */

sendAdminNewReservationEmail(reservation)
  .catch((emailError) => {
    console.error(
      "ADMIN EMAIL ERROR:",
      emailError
    );
  });

    } catch (error) {
      console.error(
        "CREATE RESERVATION ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not submit reservation."
      });
    }
  }
);

/* =========================================================
   GET ALL RESERVATIONS
========================================================= */

app.get(
  "/api/reservations",
  authenticate,
  async (req, res) => {
    try {
      const result =
        await pool.query(`
          SELECT
            id,
            name,
            phone,
            email,
            TO_CHAR(date, 'YYYY-MM-DD') AS date,
            TO_CHAR(time, 'HH24:MI') AS time,
            guests,
            status,
            created_at,
            confirmed_at,
            cancelled_at
          FROM reservations
          ORDER BY
            date ASC,
            time ASC,
            id DESC
        `);

      res.json(
        result.rows
      );
    } catch (error) {
      console.error(
        "GET RESERVATIONS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not load reservations."
      });
    }
  }
);

/* =========================================================
   CHANGE RESERVATION STATUS
========================================================= */

app.patch(
  "/api/reservations/:id/status",
  authenticate,
  async (req, res) => {
    try {
      const id =
        Number(req.params.id);

      const {
        status
      } = req.body;

      const allowedStatuses = [
        "pending",
        "confirmed",
        "cancelled",
        "completed"
      ];

      if (
        !Number.isInteger(id)
      ) {
        return res.status(400).json({
          error:
            "Invalid reservation ID."
        });
      }

      if (
        !allowedStatuses.includes(
          status
        )
      ) {
        return res.status(400).json({
          error:
            "Invalid reservation status."
        });
      }

      const existing =
        await pool.query(
          `
          SELECT *
          FROM reservations
          WHERE id = $1
          `,
          [id]
        );

      if (
        existing.rows.length === 0
      ) {
        return res.status(404).json({
          error:
            "Reservation not found."
        });
      }

      const reservation =
        existing.rows[0];

      let confirmedAt =
        reservation.confirmed_at;

      let cancelledAt =
        reservation.cancelled_at;

      if (
        status === "confirmed"
      ) {
        confirmedAt =
          new Date();
      }

      if (
        status === "cancelled"
      ) {
        cancelledAt =
          new Date();
      }

      const updatedResult =
        await pool.query(
          `
          UPDATE reservations
          SET
            status = $1,
            confirmed_at = $2,
            cancelled_at = $3
          WHERE id = $4
          RETURNING *
          `,
          [
            status,
            confirmedAt,
            cancelledAt,
            id
          ]
        );

      const updated =
        updatedResult.rows[0];

      /* CUSTOMER EMAIL */

      if (
        status === "confirmed" ||
        status === "cancelled"
      ) {
        try {
          await sendCustomerStatusEmail(
            updated
          );
        } catch (emailError) {
          console.error(
            "CUSTOMER EMAIL ERROR:",
            emailError
          );
        }
      }

      res.json({
        success: true,
        reservation:
          updated
      });
    } catch (error) {
      console.error(
        "STATUS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not update reservation."
      });
    }
  }
);

/* =========================================================
   DELETE RESERVATION
========================================================= */

app.delete(
  "/api/reservations/:id",
  authenticate,
  async (req, res) => {
    try {
      const id =
        Number(req.params.id);

      if (
        !Number.isInteger(id)
      ) {
        return res.status(400).json({
          error:
            "Invalid reservation ID."
        });
      }

      const existing =
        await pool.query(
          `
          SELECT id
          FROM reservations
          WHERE id = $1
          `,
          [id]
        );

      if (
        existing.rows.length === 0
      ) {
        return res.status(404).json({
          error:
            "Reservation not found."
        });
      }

      await pool.query(
        `
        DELETE FROM reservations
        WHERE id = $1
        `,
        [id]
      );

      res.json({
        success: true,
        message:
          "Reservation deleted."
      });
    } catch (error) {
      console.error(
        "DELETE RESERVATION ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not delete reservation."
      });
    }
  }
);

/* =========================================================
   CSV EXPORT
========================================================= */

app.get(
  "/api/reservations/export.csv",
  authenticate,
  async (req, res) => {
    try {
      const result =
        await pool.query(`
          SELECT
            id,
            name,
            phone,
            email,
            TO_CHAR(date, 'YYYY-MM-DD') AS date,
            TO_CHAR(time, 'HH24:MI') AS time,
            guests,
            status,
            created_at,
            confirmed_at,
            cancelled_at
          FROM reservations
          ORDER BY
            date ASC,
            time ASC
        `);

      const reservations =
        result.rows;

      const headers = [
        "ID",
        "Name",
        "Phone",
        "Email",
        "Date",
        "Time",
        "Guests",
        "Status",
        "Created At",
        "Confirmed At",
        "Cancelled At"
      ];

      function csvEscape(value) {
        if (
          value === null ||
          value === undefined
        ) {
          return "";
        }

        return `"${String(value)
          .replace(/"/g, '""')}"`;
      }

      const lines = [
        headers.join(",")
      ];

      for (
        const reservation
        of reservations
      ) {
        lines.push(
          [
            reservation.id,
            reservation.name,
            reservation.phone,
            reservation.email,
            reservation.date,
            reservation.time,
            reservation.guests,
            reservation.status,
            reservation.created_at,
            reservation.confirmed_at,
            reservation.cancelled_at
          ]
            .map(csvEscape)
            .join(",")
        );
      }

      const csv =
        lines.join("\r\n");

      res.setHeader(
        "Content-Type",
        "text/csv; charset=utf-8"
      );

      res.setHeader(
        "Content-Disposition",
        `attachment; filename="ich-rewa-reservations-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`
      );

      res.send(
        "\uFEFF" + csv
      );
    } catch (error) {
      console.error(
        "CSV ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not export reservations."
      });
    }
  }
);

/* =========================================================
   GET APPROVED REVIEWS
========================================================= */

app.get(
  "/api/reviews",
  async (req, res) => {
    try {
      const result =
        await pool.query(`
          SELECT
            id,
            name,
            rating,
            review,
            created_at
          FROM reviews
          WHERE status = 'approved'
          ORDER BY
            created_at DESC,
            id DESC
        `);

      const reviews =
        result.rows;

      const average =
        reviews.length > 0
          ? reviews.reduce(
              (sum, item) =>
                sum + Number(item.rating),
              0
            ) / reviews.length
          : 0;

      res.json({
        average:
          Number(
            average.toFixed(1)
          ),

        reviews
      });
    } catch (error) {
      console.error(
        "GET REVIEWS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not load reviews."
      });
    }
  }
);

/* =========================================================
   SUBMIT REVIEW
========================================================= */

app.post(
  "/api/reviews",
  reviewLimiter,
  async (req, res) => {
    try {
      const name =
        String(
          req.body.name || ""
        ).trim();

      const rating =
        Number(
          req.body.rating
        );

      const review =
        String(
          req.body.review || ""
        ).trim();

      /* NAME */

      if (
        name.length < 2 ||
        name.length > 60
      ) {
        return res.status(400).json({
          error:
            "Invalid name."
        });
      }

      /* RATING */

      if (
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5
      ) {
        return res.status(400).json({
          error:
            "Rating must be between 1 and 5."
        });
      }

      /* REVIEW */

      if (
        review.length < 3 ||
        review.length > 500
      ) {
        return res.status(400).json({
          error:
            "Review must be between 3 and 500 characters."
        });
      }

      const result =
        await pool.query(
          `
          INSERT INTO reviews
          (
            name,
            rating,
            review,
            status
          )
          VALUES
          ($1, $2, $3, 'pending')
          RETURNING id
          `,
          [
            name,
            rating,
            review
          ]
        );

      res.status(201).json({
        success: true,

        message:
          "Review submitted successfully and is awaiting approval.",

        id:
          result.rows[0].id
      });
    } catch (error) {
      console.error(
        "SUBMIT REVIEW ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not save review."
      });
    }
  }
);

/* =========================================================
   ADMIN - GET ALL REVIEWS
========================================================= */

app.get(
  "/api/admin/reviews",
  authenticate,
  async (req, res) => {
    try {
      const result =
        await pool.query(`
          SELECT
            id,
            name,
            rating,
            review,
            status,
            created_at
          FROM reviews
          ORDER BY
            created_at DESC,
            id DESC
        `);

      res.json(
        result.rows
      );
    } catch (error) {
      console.error(
        "ADMIN GET REVIEWS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not load reviews."
      });
    }
  }
);

/* =========================================================
   ADMIN - CHANGE REVIEW STATUS
========================================================= */

app.patch(
  "/api/admin/reviews/:id/status",
  authenticate,
  async (req, res) => {
    try {
      const id =
        Number(req.params.id);

      const {
        status
      } = req.body;

      const allowedStatuses = [
        "pending",
        "approved",
        "rejected"
      ];

      if (
        !Number.isInteger(id)
      ) {
        return res.status(400).json({
          error:
            "Invalid review ID."
        });
      }

      if (
        !allowedStatuses.includes(
          status
        )
      ) {
        return res.status(400).json({
          error:
            "Invalid review status."
        });
      }

      const result =
        await pool.query(
          `
          UPDATE reviews
          SET status = $1
          WHERE id = $2
          RETURNING *
          `,
          [
            status,
            id
          ]
        );

      if (
        result.rows.length === 0
      ) {
        return res.status(404).json({
          error:
            "Review not found."
        });
      }

      res.json({
        success: true,
        review:
          result.rows[0]
      });
    } catch (error) {
      console.error(
        "REVIEW STATUS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not update review."
      });
    }
  }
);

/* =========================================================
   ADMIN - DELETE REVIEW
========================================================= */

app.delete(
  "/api/admin/reviews/:id",
  authenticate,
  async (req, res) => {
    try {
      const id =
        Number(req.params.id);

      if (
        !Number.isInteger(id)
      ) {
        return res.status(400).json({
          error:
            "Invalid review ID."
        });
      }

      const result =
        await pool.query(
          `
          DELETE FROM reviews
          WHERE id = $1
          RETURNING id
          `,
          [id]
        );

      if (
        result.rows.length === 0
      ) {
        return res.status(404).json({
          error:
            "Review not found."
        });
      }

      res.json({
        success: true,
        message:
          "Review deleted."
      });
    } catch (error) {
      console.error(
        "DELETE REVIEW ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not delete review."
      });
    }
  }
);


/* =========================================================
   ICH CAFE ASSISTANT — HYBRID RULES + OPTIONAL AI
========================================================= */

const ICH_MENU = {
  "Coffee & Tea": [
    ["Hot Coffee", "Classic hot coffee", "₹42"],
    ["Special Cold Coffee", "Rich, chilled coffee", "₹120"],
    ["Nescafe", "Classic instant coffee", "₹54"],
    ["Tea", "Indian tea", "₹36"],
    ["Hot Milk", "Warm milk", "₹54"],
    ["Lassi", "Cool, creamy yoghurt drink", "₹120"]
  ],
  "South Indian": [
    ["Masala Dosa", "Dosa with spiced potato filling", "₹198"],
    ["Rawa Masala Dosa", "Crisp semolina dosa with masala", "₹210"],
    ["Idli with Sambhar", "Soft idli served with sambhar", "Price not listed"],
    ["Vada with Sambhar", "Crisp vada with sambhar", "Price not listed"],
    ["Mysore Masala Dosa", "Mysore-style dosa with masala", "Price not listed"],
    ["Paneer Dosa", "Dosa with paneer filling", "Price not listed"]
  ],
  "Snacks & Chaat": [
    ["Vegetable Cutlet", "2 pieces", "Price not listed"],
    ["Bread Pakoda", "2 pieces", "Price not listed"],
    ["Vegetable Pakoda", "Classic Indian fritters", "Price not listed"],
    ["Dahi Vada", "Soft vada with yoghurt", "Price not listed"],
    ["Chole Bhature", "Classic chole with bhature", "Price not listed"],
    ["Toast with Butter", "Toasted bread with butter", "Price not listed"]
  ],
  "Sandwiches": [
    ["Vegetable Sandwich", "Fresh vegetable sandwich", "Price not listed"],
    ["Cheese Sandwich", "Cheese-filled sandwich", "Price not listed"],
    ["Grilled Cheese Sandwich", "Golden grilled cheese sandwich", "₹198"],
    ["Chicken Sandwich", "Chicken sandwich", "Price not listed"],
    ["Grilled Paneer Sandwich", "Grilled paneer sandwich", "Price not listed"]
  ],
  "Main Course": [
    ["Palak Paneer", "Paneer in spinach gravy", "Price not listed"],
    ["Aloo Dum Kashmiri", "Kashmiri-style potato curry", "Price not listed"],
    ["Aloo Matar", "Potato and peas curry", "Price not listed"],
    ["Dal Tadka", "Tempered yellow lentils", "Price not listed"],
    ["Jeera Fried Rice", "Cumin fried rice", "Price not listed"],
    ["Chicken Fried Rice", "Chicken fried rice", "Price not listed"]
  ],
  "Dosa": [
    ["Sada Dosa", "Classic plain dosa", "Price not listed"],
    ["Onion Dosa", "Dosa with onion", "Price not listed"],
    ["Cheese Masala Dosa", "Cheese and masala dosa", "Price not listed"],
    ["Paneer Chilli Dosa", "Paneer chilli dosa", "Price not listed"],
    ["Plain Rava Dosa", "Crisp rava dosa", "Price not listed"]
  ]
};

const assistantLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 35,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many assistant messages. Please wait a little and try again." }
});

function assistantRuleReply(message) {
  const q = String(message || '').toLowerCase().trim();

  if (/\b(hi|hello|hey|namaste)\b/.test(q)) {
    return "Hello! I'm the virtual assistant on this Indian Coffee House Rewa website. I can help with menu information, listed prices and reservation steps. What would you like to know?";
  }

  if (/\b(best|recommend|recommendation|suggest|what should i (try|order)|pick)\b/.test(q) && /\b(food|dish|eat|try|order|item|menu|pick)\b/.test(q)) {
    return "If you want a classic option from the website's listed menu, Masala Dosa (₹198) is a reasonable pick. I can't verify which dish is most popular or best-tasting. If you tell me whether you prefer a snack, a full meal or something light, I can narrow it down.";
  }

  if (/\b(difference|differentiate|vs\.?|versus|compare)\b/.test(q) && /\bsamosa\b/.test(q) && /\b(chai|tea)\b/.test(q)) {
    return "A samosa is a savoury snack, usually a pastry filled with spiced ingredients. Chai is a tea-based drink, often prepared with milk and spices. So, samosa is food to eat; chai is a beverage to drink.";
  }

  // Answer common food questions directly instead of treating every mention
  // of dosa/idli as a request to print the complete menu.
  if (/\b(difference|differentiate|vs\.?|versus|compare)\b/.test(q) && /\bdosa\b/.test(q) && /\bidli\b/.test(q)) {
    return "Dosa and idli are both South Indian foods made from fermented rice-and-lentil batter, but they are prepared differently. Idli is a soft, fluffy cake steamed in a mould. Dosa is a thin batter spread on a hot griddle and cooked like a crepe, usually until the surface is lightly crisp. In short: idli is steamed and soft; dosa is griddle-cooked and usually flatter and crispier.";
  }

  if (/\bwhat is (an? )?idli\b|\b(idli) meaning\b/.test(q)) {
    return "Idli is a soft, round South Indian steamed cake commonly made from fermented rice-and-lentil batter. The website lists Idli with Sambhar; its price is not listed.";
  }

  if (/\bwhat is (a )?dosa\b|\b(dosa) meaning\b/.test(q)) {
    return "Dosa is a thin South Indian crepe made from fermented rice-and-lentil batter and cooked on a hot griddle. The website lists several dosa varieties; some prices are not listed.";
  }

  if (/\b(recommend|suggest|which).{0,30}\b(coffee|drink)\b|\b(coffee|drink).{0,30}\b(recommend|suggest)\b/.test(q)) {
    return "The menu lists Hot Coffee (₹42), Nescafe (₹54) and Special Cold Coffee (₹120). If you want a hot drink, Hot Coffee is the straightforward option; if you prefer a cold drink, choose Special Cold Coffee. The menu does not provide enough detail to compare their taste.";
  }

  if (/\b(reserve|reservation|book|booking|table)\b/.test(q)) {
    return "To request a table, open the Reservations section and submit your name, phone number, email, date, time and guest count. The request is saved as pending until the website administrator reviews it. I cannot create or change a reservation from this chat.";
  }

  if (/\b(cancel|change|modify)\b/.test(q) && /\b(reservation|booking|table)\b/.test(q)) {
    return "For a change or cancellation, please contact the restaurant using the contact details shown on the website. The assistant cannot change or cancel an existing reservation.";
  }

  if (/\b(hour|opening hours|open|close|timing)\b/.test(q)) {
    return "The reservation form accepts times from 7:00 AM to 11:00 PM. That is the form's booking-time limit, not confirmation of the café's actual operating hours. Please verify opening hours with the restaurant.";
  }

  if (/\b(where|location|address|map|reach)\b/.test(q)) {
    return "The website identifies the café as Indian Coffee House, Rewa, Madhya Pradesh. A full street address is not configured in this assistant; please use the Contact section of the website for available location details.";
  }

  if (/\b(contact|phone number|email address)\b/.test(q)) {
    return "Please use the contact information displayed in the Contact section of the website. A separate verified contact number or email is not configured in this assistant.";
  }

  // Answer a question about one named menu item without printing every item.
  const allItems = Object.values(ICH_MENU).flat();
  const matchedItem = allItems.find(item => q.includes(item[0].toLowerCase()));
  if (matchedItem) {
    return `${matchedItem[0]} is listed on the website under the menu. ${matchedItem[1]}. ${matchedItem[2] === 'Price not listed' ? 'Its price is not listed; please confirm it with the restaurant.' : `The listed price is ${matchedItem[2]}.`}`;
  }

  if (/\b(price|cost|how much|₹|rupee)\b/.test(q)) {
    const priced = allItems.filter(item => item[2].startsWith('₹'));
    return "Prices currently shown on the website: " + priced.map(item => `${item[0]} ${item[2]}`).join('; ') + ". Other listed menu items do not currently have a price shown.";
  }

  // Print the full menu only when the visitor actually asks to see it.
  if (/\b(show|see|display|list)\b.{0,25}\b(menu|food|items|dishes)\b|\b(full|complete) menu\b|\bwhat (food|items|dishes) (do you|does the café) (serve|have)\b/.test(q)) {
    const lines = Object.entries(ICH_MENU).map(([category, items]) =>
      `${category}: ${items.map(item => `${item[0]} (${item[2]})`).join(', ')}`
    );
    return "Here is the menu currently listed on this website. Items marked 'Price not listed' need to be confirmed with the restaurant:\n\n" + lines.join('\n');
  }

  return "I can answer questions about individual menu items, listed prices, reservation steps and information shown on this website. You can ask about a specific dish or say 'Show me the menu'.";
}

async function getAssistantReply(message, adminContext = false, metrics = null) {
  const knowledgeEntries = await getActiveAssistantKnowledge();
  const knowledgeReply = findKnowledgeReply(message, knowledgeEntries);
  let fallback = knowledgeReply || assistantRuleReply(message);

  // Preserve the existing live admin dashboard summaries.
  if (adminContext && metrics) {
    const q = String(message).toLowerCase();
    const b = metrics.reservations;
    const r = metrics.reviews;

    if (/(review|rating|feedback)/.test(q)) {
      fallback = `Review snapshot: ${r.total} total reviews, ${r.pending} pending approval, and an average rating of ${r.average ?? 'not available'}. You can moderate reviews in the Reviews section.`;
    } else if (/(pending|confirmed|booking|reservation|today|summary|summar)/.test(q)) {
      fallback = `Live dashboard snapshot: ${b.total} total reservations, ${b.pending} pending, ${b.confirmed} confirmed, and ${b.today} scheduled for today. ${r.total} reviews are recorded, with ${r.pending} awaiting approval. Open Reservations or Reviews to take action.`;
    } else {
      fallback = `I can summarize your live dashboard: ${b.total} reservations (${b.pending} pending, ${b.confirmed} confirmed; ${b.today} today) and ${r.total} reviews (average ${r.average ?? 'not available'}, ${r.pending} pending). Ask about bookings or reviews for a focused summary.`;
    }
  }

  // Cloudflare credentials are read only on the server; never log the token.
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const model = process.env.CLOUDFLARE_MODEL || '@cf/google/gemma-4-26b-a4b-it';

  if (!accountId || !apiToken) {
    console.warn('ICH ASSISTANT: Cloudflare AI is not configured; using rules-based replies.');
    return { reply: fallback, source: knowledgeReply && !adminContext ? 'knowledge' : 'rules' };
  }

  try {
    const systemPrompt = `You are a virtual assistant embedded in a sample Indian Coffee House Rewa website. You are not the owner, an employee, or an official representative of the restaurant. Never claim to speak on behalf of the restaurant, and avoid phrases such as "our restaurant" or "our menu"; say "the website lists" instead.
Answer the visitor's actual question directly. Keep the answer concise, clear and conversational. Use short paragraphs with a blank line between separate ideas. Use bullets only when listing multiple items. Never send a long unformatted block when a short structured answer will do.
Do not dump or repeat the full menu unless the visitor explicitly asks to see the menu.
Do not turn a question about one dish into a menu listing.
Use the menu data only for claims about what this website lists and its prices. Never invent menu items or prices. If an item's price is marked "Price not listed", say exactly that and suggest confirming with the restaurant.
You may use ordinary general knowledge to explain food terms or compare dishes, but do not claim those details are special features of this restaurant's recipe.
Never invent contact details, opening hours, availability, policies or booking status.
The reservation form accepts times from 7:00 AM to 11:00 PM; this is a form limit, not verified café operating hours.
For reservations, explain the website form; never claim to create, cancel or modify a booking.
Never claim to perform admin actions.
Menu data: ${JSON.stringify(ICH_MENU)}
Admin-managed verified knowledge (use only relevant entries; if an entry does not answer the question, say the information is not available): ${JSON.stringify(knowledgeEntries)}
${adminContext
  ? 'You are speaking to the website administrator. You may explain the supplied dashboard summary but must not claim to perform admin actions.'
  : 'You are speaking to a customer.'}`;

    console.log(`ICH ASSISTANT: sending request to Cloudflare AI (model: ${model}; admin: ${Boolean(adminContext)}).`);
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiToken}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: String(message).slice(0, 1200) }
          ],
          temperature: 0.2,
          max_tokens: 300
        }),
        signal: AbortSignal.timeout(20000)
      }
    );

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Cloudflare AI returned HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 250)}` : ''}`);
    }

    const data = await response.json();
    const result = data.result || data;
    const reply = result.choices?.[0]?.message?.content;
    const cleanReply = typeof reply === 'string' ? reply.trim() : '';

    if (!cleanReply) {
      throw new Error('Cloudflare AI returned an empty or unexpected response.');
    }

    console.log('ICH ASSISTANT: Cloudflare AI reply received successfully.');
    return { reply: cleanReply.slice(0, 1800), source: 'cloudflare' };
  } catch (error) {
    console.error('ICH CLOUDFLARE AI FALLBACK:', error.message);
    return { reply: fallback, source: knowledgeReply && !adminContext ? 'knowledge' : 'rules' };
  }
}

async function saveAssistantMessage(role, message, source, isAdmin) {
  try {
    await pool.query(
      "INSERT INTO assistant_messages(role,message,source,is_admin) VALUES($1,$2,$3,$4)",
      [role, String(message).slice(0, 1800), source, Boolean(isAdmin)]
    );
  } catch (error) {
    console.error("ASSISTANT LOG ERROR:", error.message);
  }
}

/* =========================================================
   ADMIN-MANAGED ASSISTANT KNOWLEDGE
========================================================= */

const KNOWLEDGE_CATEGORIES = new Set([
  "Menu & Prices", "Restaurant Information", "FAQs",
  "Reservations & Policies", "Food Information", "Other"
]);

function validateKnowledgeInput(body, partial = false) {
  const input = body && typeof body === "object" ? body : {};
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(input, "category")) {
    result.category = String(input.category || "").trim();
    if (!KNOWLEDGE_CATEGORIES.has(result.category)) return { error: "Choose a valid knowledge category." };
  }
  if (!partial || Object.prototype.hasOwnProperty.call(input, "title")) {
    result.title = String(input.title || "").trim();
    if (!result.title || result.title.length > 160) return { error: "Title is required and must be 160 characters or fewer." };
  }
  if (!partial || Object.prototype.hasOwnProperty.call(input, "content")) {
    result.content = String(input.content || "").trim();
    if (!result.content || result.content.length > 8000) return { error: "Information is required and must be 8,000 characters or fewer." };
  }
  if (!partial || Object.prototype.hasOwnProperty.call(input, "keywords")) {
    const raw = Array.isArray(input.keywords) ? input.keywords : String(input.keywords || "").split(",");
    result.keywords = [...new Set(raw.map(value => String(value).trim().slice(0, 60)).filter(Boolean))].slice(0, 20);
  }
  if (Object.prototype.hasOwnProperty.call(input, "is_active")) result.is_active = Boolean(input.is_active);
  return { value: result };
}

app.get("/api/admin/assistant/knowledge", authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id,category,title,content,keywords,is_active,created_at,updated_at
       FROM assistant_knowledge ORDER BY updated_at DESC, id DESC`
    );
    return res.json({ success: true, entries: result.rows });
  } catch (error) {
    console.error("KNOWLEDGE LIST ERROR:", error.message);
    return res.status(500).json({ error: "Could not load assistant knowledge." });
  }
});

app.post("/api/admin/assistant/knowledge", authenticate, async (req, res) => {
  const validated = validateKnowledgeInput(req.body);
  if (validated.error) return res.status(400).json({ error: validated.error });
  const { category, title, content, keywords } = validated.value;
  try {
    const result = await pool.query(
      `INSERT INTO assistant_knowledge(category,title,content,keywords,is_active)
       VALUES($1,$2,$3,$4,TRUE)
       RETURNING id,category,title,content,keywords,is_active,created_at,updated_at`,
      [category, title, content, keywords]
    );
    return res.status(201).json({ success: true, entry: result.rows[0] });
  } catch (error) {
    console.error("KNOWLEDGE CREATE ERROR:", error.message);
    return res.status(500).json({ error: "Could not save this knowledge entry." });
  }
});

app.patch("/api/admin/assistant/knowledge/:id", authenticate, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ error: "Invalid knowledge entry ID." });
  const validated = validateKnowledgeInput(req.body, true);
  if (validated.error) return res.status(400).json({ error: validated.error });
  const fields = validated.value;
  const allowed = ["category", "title", "content", "keywords", "is_active"];
  const keys = allowed.filter(key => Object.prototype.hasOwnProperty.call(fields, key));
  if (!keys.length) return res.status(400).json({ error: "No changes were provided." });
  const columnMap = { category: "category", title: "title", content: "content", keywords: "keywords", is_active: "is_active" };
  const values = keys.map(key => fields[key]);
  const sets = keys.map((key, index) => `${columnMap[key]}=$${index + 1}`);
  values.push(req.params.id);
  try {
    const result = await pool.query(
      `UPDATE assistant_knowledge SET ${sets.join(",")}, updated_at=CURRENT_TIMESTAMP
       WHERE id=$${values.length}
       RETURNING id,category,title,content,keywords,is_active,created_at,updated_at`,
      values
    );
    if (!result.rowCount) return res.status(404).json({ error: "Knowledge entry not found." });
    return res.json({ success: true, entry: result.rows[0] });
  } catch (error) {
    console.error("KNOWLEDGE UPDATE ERROR:", error.message);
    return res.status(500).json({ error: "Could not update this knowledge entry." });
  }
});

app.delete("/api/admin/assistant/knowledge/:id", authenticate, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ error: "Invalid knowledge entry ID." });
  try {
    const result = await pool.query("DELETE FROM assistant_knowledge WHERE id=$1 RETURNING id", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Knowledge entry not found." });
    return res.json({ success: true, deletedId: result.rows[0].id });
  } catch (error) {
    console.error("KNOWLEDGE DELETE ERROR:", error.message);
    return res.status(500).json({ error: "Could not delete this knowledge entry." });
  }
});

async function getActiveAssistantKnowledge() {
  try {
    const result = await pool.query(
      `SELECT category,title,content,keywords FROM assistant_knowledge
       WHERE is_active=TRUE ORDER BY category,title LIMIT 25`
    );
    return result.rows;
  } catch (error) {
    console.error("ASSISTANT KNOWLEDGE READ ERROR:", error.message);
    return [];
  }
}

function findKnowledgeReply(message, entries) {
  const normalize = value => String(value || "").toLowerCase().replace(/[^\p{L}\p{N}₹]+/gu, " ").trim();
  const query = normalize(message);
  if (!query) return null;
  let best = null;
  let bestScore = 0;
  for (const entry of entries) {
    const phrases = [entry.title, ...(Array.isArray(entry.keywords) ? entry.keywords : [])]
      .map(normalize).filter(Boolean);
    let score = 0;
    for (const phrase of phrases) {
      if (query.includes(phrase)) score = Math.max(score, 1 + phrase.length / 200);
      else {
        const words = phrase.split(/\s+/).filter(word => word.length > 2);
        if (words.length) {
          const overlap = words.filter(word => query.split(/\s+/).includes(word)).length / words.length;
          score = Math.max(score, overlap);
        }
      }
    }
    if (score > bestScore) { bestScore = score; best = entry; }
  }
  return best && bestScore >= 0.5 ? best.content : null;
}

app.post("/api/assistant/chat", assistantLimiter, async (req, res) => {
  try {
    const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
    if (!message || message.length > 1200) {
      return res.status(400).json({ error: "Please enter a message (maximum 1,200 characters)." });
    }
    const result = await getAssistantReply(message, false);
    await saveAssistantMessage("user", message, "customer", false);
    await saveAssistantMessage("assistant", result.reply, result.source, false);
    return res.json({ success: true, reply: result.reply, mode: result.source });
  } catch (error) {
    console.error("CUSTOMER ASSISTANT ERROR:", error);
    return res.status(500).json({ error: "The assistant is temporarily unavailable." });
  }
});

app.post("/api/admin/assistant/chat", authenticate, assistantLimiter, async (req, res) => {
  try {
    const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
    if (!message || message.length > 1200) {
      return res.status(400).json({ error: "Please enter a message (maximum 1,200 characters)." });
    }
    const [bookingResult, reviewResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending,
        COUNT(*) FILTER (WHERE status='confirmed')::int AS confirmed,
        COUNT(*) FILTER (WHERE date=CURRENT_DATE)::int AS today
        FROM reservations`),
      pool.query(`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending,
        ROUND(AVG(rating)::numeric,1) AS average
        FROM reviews`)
    ]);
    const summary = `Current database snapshot: reservations=${JSON.stringify(bookingResult.rows[0])}; reviews=${JSON.stringify(reviewResult.rows[0])}.`;
    const adminQuestion = `${message}\n\nDashboard snapshot: ${summary}`;
    const metrics = { reservations: bookingResult.rows[0], reviews: reviewResult.rows[0] };
    const result = await getAssistantReply(adminQuestion, true, metrics);
    await saveAssistantMessage("user", message, "admin", true);
    await saveAssistantMessage("assistant", result.reply, result.source, true);
    return res.json({ success: true, reply: result.reply, mode: result.source, summary: { reservations: bookingResult.rows[0], reviews: reviewResult.rows[0] } });
  } catch (error) {
    console.error("ADMIN ASSISTANT ERROR:", error);
    return res.status(500).json({ error: "Could not prepare assistant insights." });
  }
});

app.get("/api/admin/assistant/summary", authenticate, async (req, res) => {
  try {
    const [bookingResult, reviewResult, recentResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending,
        COUNT(*) FILTER (WHERE status='confirmed')::int AS confirmed,
        COUNT(*) FILTER (WHERE date=CURRENT_DATE)::int AS today
        FROM reservations`),
      pool.query(`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending,
        ROUND(AVG(rating)::numeric,1) AS average
        FROM reviews`),
      pool.query(`SELECT role,message,source,is_admin,created_at FROM assistant_messages
        WHERE is_admin=FALSE ORDER BY created_at DESC LIMIT 12`)
    ]);
    res.json({ reservations: bookingResult.rows[0], reviews: reviewResult.rows[0], recentCustomerChats: recentResult.rows });
  } catch (error) {
    console.error("ASSISTANT SUMMARY ERROR:", error);
    res.status(500).json({ error: "Could not load assistant summary." });
  }
});

/* =========================================================
   SERVE FRONTEND
========================================================= */

app.use(
  express.static(
    path.join(
      __dirname,
      "..",
      "public"
    )
  )
);

/* =========================================================
   404 API HANDLER
========================================================= */

app.use(
  "/api",
  (req, res) => {
    res.status(404).json({
      error:
        "API endpoint not found."
    });
  }
);

/* =========================================================
   GENERAL ERROR HANDLER
========================================================= */

app.use(
  (error, req, res, next) => {
    console.error(
      "UNHANDLED ERROR:",
      error
    );

    res.status(500).json({
      error:
        "Internal server error."
    });
  }
);

/* =========================================================
   START SERVER
========================================================= */

async function startServer() {
  await initializeDatabase();

  app.listen(
    PORT,
    () => {
      console.log(
        `Indian Coffee House server running on port ${PORT}`
      );

      console.log(
        `http://localhost:${PORT}`
      );
    }
  );
}

startServer();


