const multer = require("multer");
const express = require("express");
const mysql = require("mysql2");
const cors = require("cors");
const morgan = require("morgan");
const bodyParser = require("body-parser");
const os = require("os");
const bcrypt = require("bcrypt");

const app = express();
const storage = multer.memoryStorage(); // เก็บไฟล์ใน memory
const upload = multer({ storage });

const PORT = process.env.PORT || 3000;
// const port = 3000;

app.use(bodyParser.json({ limit: "10mb" }));
app.use(cors());
app.use(morgan("dev"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ✅ ใช้ connection pool
const db = mysql
  .createPool({
    connectionLimit: 10,
    host: "202.28.34.203",
    port: "3306",
    user: "mb68_66011212222",
    password: "@Hq27hP@LnQo",
    database: "mb68_66011212222",
  })
  .promise();

// ✅ ทดสอบ connection
(async () => {
  try {
    const conn = await db.getConnection();
    console.log("✅ Connected to MySQL database 'mb68_66011212222'.");
    conn.release();
  } catch (err) {
    console.error("❌ Database connection failed:", err.message);
  }
})();
// Base route
app.get("/", (req, res) => res.send("Hello Delivery"));

// ----------------- USER -----------------

// GET all users
app.get("/user", async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT UserID, Phone, Name, Image, Role FROM Client"
    );
    res.json({ success: true, users: rows });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// 🔍 ค้นหาผู้ใช้ด้วยเบอร์โทรศัพท์ (พร้อมที่อยู่ล่าสุด)
app.get("/user/phone/:phone", async (req, res) => {
  const phone = req.params.phone;

  if (!phone) {
    return res
      .status(400)
      .json({ success: false, message: "Phone number is required" });
  }

  try {
    const [rows] = await db.query(
      `
      SELECT 
        c.UserID,
        c.Phone,
        c.Name,
        c.Image,
        c.Role,
        a.AddText AS Address,
        a.Latitude,
        a.Longitude
      FROM Client c
      LEFT JOIN Address a ON c.UserID = a.UserID
      WHERE c.Phone = ?
      ORDER BY a.AddID DESC
      LIMIT 1
      `,
      [phone]
    );

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    res.json({ success: true, user: rows[0] });
  } catch (err) {
    console.error("Error searching user by phone:", err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET user by ID
app.get("/user/:id", async (req, res) => {
  const UserID = req.params.id;
  try {
    const [rows] = await db.query(
      "SELECT UserID, Phone, Name, Image, Role FROM Client WHERE UserID = ?",
      [UserID]
    );
    if (rows.length === 0)
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    res.json({ success: true, user: rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Login user
app.post("/user/login", async (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Phone and Password required" });
  }

  try {
    // ดึงข้อมูล Client พร้อมพิกัดล่าสุดจาก Address
    const [results] = await db.query(
      `
      SELECT c.UserID, c.Phone, c.Name, c.Image, c.Role, a.Latitude, a.Longitude, a.AddText AS Address, c.Password
      FROM Client c
      LEFT JOIN Address a ON c.UserID = a.UserID
      WHERE c.Phone = ?
      ORDER BY a.AddID DESC
      LIMIT 1
    `,
      [phone]
    );

    if (results.length === 0) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid credentials" });
    }

    const user = results[0];
    const match = await bcrypt.compare(password, user.Password);
    if (!match) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid credentials" });
    }

    delete user.Password; // ลบ password ก่อนส่งกลับ
    res.json({ success: true, person: user });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Sign up user
app.post("/signup/user", async (req, res) => {
  const {
    Phone,
    Password,
    Name,
    Image,
    Role,
    Latitude,
    Longitude,
    Address: AddText,
  } = req.body;
  const NameVal = Name || "";
  const RoleVal = Role || "Receiver";

  if (!Phone || !Password) {
    return res
      .status(400)
      .json({ success: false, message: "Phone and Password required" });
  }

  try {
    // แฮชรหัสผ่าน
    const hashedPassword = await bcrypt.hash(Password, 10);

    // สร้าง Client
    const [clientResult] = await db.query(
      "INSERT INTO Client (Phone, Password, Name, Image, Role) VALUES (?, ?, ?, ?, ?)",
      [Phone, hashedPassword, NameVal, Image || null, RoleVal]
    );

    const userId = clientResult.insertId;

    // สร้าง Address
    if (Latitude != null && Longitude != null) {
      await db.query(
        "INSERT INTO Address (UserID, AddText, Latitude, Longitude) VALUES (?, ?, ?, ?)",
        [userId, AddText || "", Latitude, Longitude]
      );
    }

    res.status(201).json({
      success: true,
      message: "User created",
      user: {
        UserID: userId,
        Phone,
        Name: NameVal,
        Image: Image || null,
        Role: RoleVal,
        Latitude: Latitude || null,
        Longitude: Longitude || null,
        Address: AddText || null,
      },
    });
  } catch (err) {
    console.error(err.message);
    if (err.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ success: false, message: "Phone already exists" });
    }
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST add address
app.post("/addresss", async (req, res) => {
  const { UserID, AddText, Latitude, Longitude } = req.body;

  if (!UserID || !AddText || !Latitude || !Longitude) {
    return res.status(400).json({ success: false, message: "Incomplete data" });
  }

  console.log("Received address:", req.body);

  try {
    const [result] = await db.query(
      "INSERT INTO Address (UserID, AddText, Latitude, Longitude) VALUES (?, ?, ?, ?)",
      [UserID, AddText, Latitude, Longitude]
    );

    console.log("Insert result:", result);

    res.status(201).json({
      success: true,
      AddID: result.insertId,
      message: "Address added successfully",
    });
  } catch (err) {
    console.error("Insert error:", err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// // POST add address
// app.post("/address", async (req, res) => {
//   const { UserID, AddText, Latitude, Longitude } = req.body;

//   if (!UserID || !AddText || !Latitude || !Longitude) {
//     return res.status(400).json({ success: false, message: "Incomplete data" });
//   }

//   try {
//     const [result] = await db.query(
//       "INSERT INTO Address (UserID, AddText, Latitude, Longitude) VALUES (?, ?, ?, ?)",
//       [UserID, AddText, Latitude, Longitude]
//     );

//     res.status(201).json({
//       success: true,
//       AddID: result.insertId,
//       message: "Address added successfully",
//     });
//   } catch (err) {
//     console.error(err.message);
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// });

//login
app.post("/rider/login", async (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) {
    return res
      .status(400)
      .json({ success: false, message: "กรุณากรอก Phone และ Password" });
  }

  try {
    const [results] = await db.query("SELECT * FROM Rider WHERE Phone = ?", [
      phone,
    ]);
    if (results.length === 0) {
      return res
        .status(401)
        .json({ success: false, message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
    }

    const user = results[0];

    const match = await bcrypt.compare(password, user.Password);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: "เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง",
      });
    }

    delete user.Password;
    res.json({ success: true, person: user });
  } catch (err) {
    console.error(err.message);
    res
      .status(500)
      .json({ success: false, message: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" });
  }
});

app.post("/SignUp/Rider", async (req, res) => {
  const { Phone, Password, Name, Image, VehiclePlate, VehicleImage } = req.body;

  const NameVal = Name || "";

  try {
    const hashedPassword = await bcrypt.hash(Password, 10);

    const [result] = await db.query(
      "INSERT INTO Rider (Phone, Password, Name, Image, VehiclePlate, VehicleImage) VALUES (?, ?, ?, ?, ?, ?)",
      [
        Phone,
        hashedPassword,
        NameVal,
        Image || null, // ✅ ถ้าไม่มีรูป ให้เป็น null
        VehiclePlate,
        VehicleImage || null, // ✅ ถ้าไม่มีรูป ให้เป็น null
      ]
    );

    res.status(201).json({
      success: true,
      message: "เพิ่มข้อมูลเรียบร้อย",
      Users: {
        id: result.insertId,
        Phone,
        Name: NameVal,
        Image: Image || null,
        VehiclePlate,
        VehicleImage: VehicleImage || null,
      },
    });
  } catch (err) {
    console.error(err.message);
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "เบอร์โทรนี้มีอยู่ในระบบแล้ว",
      });
    }
    res.status(500).json({
      success: false,
      message: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์",
    });
  }
});

// GET addresses by user
app.get("/address/:userId", async (req, res) => {
  const { userId } = req.params;
  try {
    const [rows] = await db.query(
      "SELECT AddID, AddText FROM Address WHERE UserID = ?",
      [userId]
    );

    const addresses = rows.map((a) => ({
      AddID: a.AddID,
      address: a.AddText, // เอาเฉพาะ AddText
    }));

    res.json({ success: true, addresses });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET addresses by user (query parameter)
app.get("/address", async (req, res) => {
  const userId = req.query.userId;
  if (!userId) {
    return res.status(400).json({ success: false, message: "userId required" });
  }

  try {
    // เลือกทั้ง AddID, AddText, Latitude, Longitude
    const [rows] = await db.query(
      "SELECT AddID, AddText, Latitude, Longitude FROM Address WHERE UserID = ?",
      [userId]
    );

    // แปลงเป็น array ของ object { AddID, address, lat, lng }
    const addresses = rows.map((a) => ({
      AddID: a.AddID,
      address: a.AddText,
      lat: a.Latitude,
      lng: a.Longitude,
    }));

    res.json({ success: true, addresses });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET user profile + addresses
app.get("/User/:id", async (req, res) => {
  const userId = req.params.id;

  try {
    // ดึงข้อมูลผู้ใช้
    const [users] = await db.query(
      "SELECT UserID, Phone, Name, Image, Role FROM Client WHERE UserID = ?",
      [userId]
    );

    if (users.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const user = users[0];

    // ดึง addresses ของผู้ใช้
    const [addressesRows] = await db.query(
      "SELECT AddID, AddText, Latitude, Longitude FROM Address WHERE UserID = ?",
      [userId]
    );

    const addresses = addressesRows.map((a) => ({
      AddID: a.AddID,
      address: a.AddText,
      lat: a.Latitude,
      lng: a.Longitude,
    }));

    res.json({ success: true, user, addresses });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ✅ สมัครเป็นผู้ขาย
app.post("/seller/register", async (req, res) => {
  const { UserID } = req.body;

  if (!UserID) {
    return res
      .status(400)
      .json({ success: false, message: "กรุณาระบุ UserID" });
  }

  try {
    // ตรวจสอบผู้ใช้ใน Client
    const [rows] = await db.query("SELECT * FROM Client WHERE UserID = ?", [
      UserID,
    ]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "ไม่พบผู้ใช้" });
    }

    const user = rows[0];

    // ถ้า Role เป็น Sender อยู่แล้ว
    if (user.Role === "Sender") {
      return res
        .status(200)
        .json({ success: true, message: "ผู้ใช้นี้เป็นผู้ขายอยู่แล้ว" });
    }

    // 1️⃣ เปลี่ยน Role ใน Client
    await db.query("UPDATE Client SET Role = 'Sender' WHERE UserID = ?", [
      UserID,
    ]);

    // 2️⃣ เพิ่มข้อมูลใน Sender table
    const [senderResult] = await db.query(
      "INSERT INTO Sender (UserID) VALUES (?)",
      [UserID]
    );

    res.json({
      success: true,
      message: "สมัครเป็นผู้ขายสำเร็จ",
      SenderID: senderResult.insertId,
    });
  } catch (err) {
    console.error("❌ Error register Sender:", err.message);
    res
      .status(500)
      .json({ success: false, message: "เกิดข้อผิดพลาดในเซิร์ฟเวอร์" });
  }
});

// ----------------- SELLER & ITEMS -----------------

// GET all seller items
app.get("/seller/items", async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT ItemID, UserID, Name, Price, Description, Image FROM SellerItems"
    );
    res.json({ success: true, items: rows });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Add item
app.post("/seller/item/add", upload.none(), async (req, res) => {
  const { UserID, Name, Price, Description, Image } = req.body;
  if (!UserID || !Name || !Price)
    return res.status(400).json({ success: false, message: "Incomplete data" });

  try {
    await db.query(
      "INSERT INTO SellerItems (UserID, Name, Price, Description, Image) VALUES (?, ?, ?, ?, ?)",
      [UserID, Name, Price, Description || "", Image || null]
    );
    res.json({ success: true, message: "Item added" });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ----------------- ORDERS -----------------

// POST add order
app.post("/order/simple/add", upload.none(), async (req, res) => {
  const { ReceiverID, SenderID, ItemID, Pickup_AddID } = req.body;
  console.log("📥 Body:", req.body);
  if (!ReceiverID || !SenderID || !ItemID || !Pickup_AddID)
    return res.status(400).json({ success: false, message: "Incomplete data" });

  try {
    const [result] = await db.query(
      "INSERT INTO Orders (ReceiverID, SenderID, ItemID, Pickup_AddID, Status) VALUES (?, ?, ?, ?, 1)",
      [ReceiverID, SenderID, ItemID, Pickup_AddID]
    );
    res.json({ success: true, OrderID: result.insertId });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET orders by receiver
app.get("/orders/user/:receiverId", async (req, res) => {
  const { receiverId } = req.params;
  try {
    const [rows] = await db.query(
      `SELECT o.OrderID, o.ReceiverID, o.SenderID, o.ItemID, o.Status, s.Name AS ItemName, s.Price, s.Image, c.Name AS SellerName
       FROM Orders o
       JOIN SellerItems s ON o.ItemID = s.ItemID
       JOIN Client c ON o.SenderID = c.UserID
       WHERE o.ReceiverID = ? AND o.Status != 4
       ORDER BY o.OrderID DESC`,
      [receiverId]
    );
    res.json({ success: true, orders: rows });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET order by ID
app.get("/order/:orderId", async (req, res) => {
  const { orderId } = req.params;
  try {
    const [rows] = await db.query(
      `SELECT o.OrderID, o.Status, o.SenderID, o.ReceiverID, o.Deli_AddID,
              s.Name AS ItemName, s.Price AS ItemPrice,
              c.Name AS ReceiverName, c.Phone AS ReceiverPhone,
              a.AddText AS DeliAddress
       FROM Orders o
       LEFT JOIN SellerItems s ON o.ItemID = s.ItemID
       LEFT JOIN Client c ON o.ReceiverID = c.UserID
       LEFT JOIN Address a ON o.ReceiverID = a.UserID
       WHERE o.OrderID = ?`,
      [orderId]
    );

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });
    }

    const order = rows[0];
    order.Items = order.ItemName
      ? [{ Name: order.ItemName, Price: order.ItemPrice, Quantity: 1 }]
      : [];

    res.json({ success: true, order });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// DELETE order by ID
app.delete("/order/:orderId", async (req, res) => {
  const { orderId } = req.params;
  const orderIdInt = parseInt(orderId, 10);

  try {
    const [result] = await db.query("DELETE FROM Orders WHERE OrderID = ?", [
      orderIdInt,
    ]);
    if (result.affectedRows === 0)
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });

    res.json({ success: true, message: "Order deleted successfully" });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Update order status
app.put("/orders/status/:orderId", upload.none(), async (req, res) => {
  const { orderId } = req.params;
  const { Status, RiderID } = req.body;
  if (!Status)
    return res.status(400).json({ success: false, message: "Status required" });

  try {
    await db.query("UPDATE Orders SET Status=?, RiderID=? WHERE OrderID=?", [
      Status,
      RiderID || null,
      orderId,
    ]);
    res.json({ success: true, message: "Order updated" });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ==================== ลบสินค้า ====================
app.delete("/seller/item/delete/:itemId", (req, res) => {
  const { itemId } = req.params;
  const sql = "DELETE FROM selleritems WHERE ItemID = ?";
  db.query(sql, [itemId], (err, result) => {
    if (err) return res.json({ success: false, message: err.message });
    res.json({ success: true });
  });
});

// ดึงออเดอร์ของผู้ขาย / sender
// app.get('/order/seller/:userid', async (req, res) => {
//   const userId = req.params.userid;

//   try {
//     // ใช้ db.query แทน pool.query
//     const [rows] = await db.query(
//       `SELECT * FROM Orders WHERE SenderID = ?`,
//       [userId]
//     );
//     res.json({ success: true, orders: rows });
//   } catch (err) {
//     console.error("❌ Fetch seller orders error:", err);
//     res.status(500).json({ success: false, message: err.message });
//   }
// });

// ดึงออเดอร์ของผู้ขาย / sender พร้อม join ข้อมูลผู้รับและ items
app.get("/order/seller/:userid", async (req, res) => {
  const userId = req.params.userid;

  try {
    const [orders] = await db.query(
      `SELECT o.OrderID, o.Status, o.SenderID, o.Deli_AddID,
              c.UserID AS ReceiverID,
              c.Name AS ReceiverName,
              c.Phone AS ReceiverPhone,
              a.AddText AS DeliAddress,
              s.ItemID, s.Name AS ItemName, s.Price AS ItemPrice
       FROM Orders o
       LEFT JOIN Client c ON o.ReceiverID = c.UserID
       LEFT JOIN Address a ON o.ReceiverID = a.UserID
       LEFT JOIN SellerItems s ON o.ItemID = s.ItemID
       WHERE o.SenderID = ? 
         AND o.Status != 4
       ORDER BY o.OrderID DESC`,
      [userId]
    );

    // Group items per OrderID
    const mapOrders = {};
    orders.forEach((order) => {
      if (!mapOrders[order.OrderID]) {
        mapOrders[order.OrderID] = {
          OrderID: order.OrderID,
          Status: order.Status,
          SenderID: order.SenderID,
          Deli_AddID: order.Deli_AddID,
          ReceiverID: order.ReceiverID,
          ReceiverName: order.ReceiverName,
          ReceiverPhone: order.ReceiverPhone,
          DeliAddress: order.DeliAddress,
          Items: [],
        };
      }
      if (order.ItemID) {
        mapOrders[order.OrderID].Items.push({
          Name: order.ItemName,
          Price: order.ItemPrice,
          Quantity: 1,
        });
      }
    });

    res.json({ success: true, orders: Object.values(mapOrders) });
  } catch (err) {
    console.error("❌ Fetch seller orders error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==================== ดึงที่อยู่ของผู้ส่ง ====================
app.get("/sender/addresses/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    // join กับ Client1 เพื่อเช็ค Role
    const [rows] = await db.query(
      `SELECT a.AddID, a.AddText
       FROM Address a
       JOIN Client c ON a.UserID = c.UserID
       WHERE a.UserID = ? AND c.Role = 'Sender'`,
      [userId]
    );

    res.json({ success: true, addresses: rows });
  } catch (err) {
    console.error("❌ Fetch sender addresses error:", err);
    res
      .status(500)
      .json({ success: false, message: "Error fetching sender addresses" });
  }
});

// ==================== อัปเดต Deli_AddID เมื่อกดส่งสินค้า ====================
app.put("/order/status/:orderId", async (req, res) => {
  const { Status, Deli_AddID } = req.body;
  const orderId = req.params.orderId;

  try {
    const [result] = await db.query(
      `UPDATE Orders SET Status = ?, Deli_AddID = ? WHERE OrderID = ?`,
      [Status, Deli_AddID, orderId]
    );
    res.json({ success: true, message: "Order updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ================== GET seller items by userId ==================
app.get("/api/seller/items/:userId", async (req, res) => {
  const userId = parseInt(req.params.userId);
  try {
    const [rows] = await pool.query(
      "SELECT ItemID, UserID, Name, Price, Description, Image, CreatedAt FROM selleritems WHERE UserID = ?",
      [userId]
    );
    res.json({ success: true, items: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ====================== ดึงสินค้าของผู้ขาย (เฉพาะ UserID ปัจจุบัน) ======================
app.get("/seller/items/:userid", async (req, res) => {
  const userId = req.params.userid;

  try {
    const [rows] = await db.query(
      `SELECT ItemID, Name, Price, UserID
       FROM SellerItems
       WHERE UserID = ? 
       ORDER BY ItemID DESC`,
      [userId]
    );

    res.json({
      success: true,
      items: rows,
    });
  } catch (err) {
    console.error("❌ Error fetching seller items:", err);
    res.status(500).json({
      success: false,
      message: "เกิดข้อผิดพลาดในการดึงข้อมูลสินค้า",
    });
  }
});

// ================== POST add new item ==================
// app.post("/api/seller/item/add", async (req, res) => {
//   const { UserID, Name, Price, Description, Image } = req.body;
//   if (!UserID || !Name || !Price) {
//     return res.status(400).json({ success: false, message: "Missing required fields" });
//   }

//   try {
//     const [result] = await pool.query(
//       "INSERT INTO selleritems (UserID, Name, Price, Description, Image) VALUES (?, ?, ?, ?, ?)",
//       [UserID, Name, Price, Description || null, Image || null]
//     );
//     res.json({ success: true, ItemID: result.insertId });
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// });

// Route เพิ่มสินค้า
app.post("/api/seller/item/add", async (req, res) => {
  try {
    console.log("🔹 Request body:", req.body); // debug
    const { UserID, Name, Price, Description, Image } = req.body;

    if (!UserID || !Name || !Price) {
      return res.status(400).json({ success: false, message: "ข้อมูลไม่ครบ" });
    }

    const [result] = await db.execute(
      "INSERT INTO SellerItems (UserID, Name, Price, Description, Image) VALUES (?, ?, ?, ?, ?)",
      [UserID, Name, Price, Description, Image]
    );

    return res.status(201).json({ success: true, itemId: result.insertId });
  } catch (error) {
    console.error("❌ Add Item Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "เกิดข้อผิดพลาดเซิร์ฟเวอร์" });
  }
});

app.post("/delivery/assign", async (req, res) => {
  try {
    const {
      SenderID,
      SenderName,
      SenderAddress,
      ReceiverID,
      ReceiverName,
      ReceiverPhone,
      ReceiverAddress,
      Items, // [{ Name, Price, Quantity }]
      Image,
    } = req.body;

    // ตรวจข้อมูลหลัก
    if (
      !SenderID ||
      !SenderName ||
      !SenderAddress ||
      !ReceiverName ||
      !ReceiverAddress
    ) {
      return res.status(400).json({ success: false, message: "ข้อมูลไม่ครบ" });
    }

    // หา AddID ของ Sender
    const [senderRows] = await db.query(
      `SELECT AddID FROM Address WHERE UserID = ? AND AddText = ?`,
      [SenderID, SenderAddress]
    );
    if (senderRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "ไม่พบที่อยู่ผู้ส่ง" });
    }
    const senderAddID = senderRows[0].AddID;

    let finalReceiverID = ReceiverID;
    let receiverAddID;

    if (!ReceiverID) {
      // หา UserID ของ Receiver
      const [receiverRows] = await db.query(
        `SELECT c.UserID FROM Client c
         JOIN Address a ON c.UserID = a.UserID
         WHERE c.Name = ? AND c.Phone = ? AND a.AddText = ?`,
        [ReceiverName, ReceiverPhone, ReceiverAddress]
      );
      if (receiverRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: "ไม่พบข้อมูลผู้รับ" });
      }
      finalReceiverID = receiverRows[0].UserID;
    }

    // หา AddID ของ Receiver
    const [receiverAddrRows] = await db.query(
      `SELECT AddID FROM Address WHERE UserID = ? AND AddText LIKE ?`,
      [finalReceiverID, `%${ReceiverAddress}%`]
    );
    if (receiverAddrRows.length === 0) {
      const [newAddr] = await db.query(
        `INSERT INTO Address (UserID, AddText) VALUES (?, ?)`,
        [finalReceiverID, ReceiverAddress]
      );
      receiverAddID = newAddr.insertId;
    } else {
      receiverAddID = receiverAddrRows[0].AddID;
    }

    const status = 1; // รอไรเดอร์

    // สร้าง Order
    let firstItemID = null;
    if (Items && Items.length > 0) {
      const [firstItemRows] = await db.query(
        `SELECT ItemID FROM SellerItems WHERE UserID = ? AND Name = ?`,
        [SenderID, Items[0].Name]
      );
      if (firstItemRows.length > 0) {
        firstItemID = firstItemRows[0].ItemID;
      }
    }

    const [orderResult] = await db.query(
      `INSERT INTO Orders (SenderID, ReceiverID, Pickup_AddID, Deli_AddID, Status, Image, ItemID)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        SenderID,
        finalReceiverID,
        senderAddID,
        receiverAddID,
        status,
        Image || null,
        firstItemID,
      ]
    );
    const newOrderID = orderResult.insertId;

    // สร้าง OrderItem สำหรับทุกสินค้า
    if (Items && Array.isArray(Items)) {
      for (const item of Items) {
        const [itemRows] = await db.query(
          `SELECT ItemID FROM SellerItems WHERE UserID = ? AND Name = ?`,
          [SenderID, item.Name]
        );
        if (itemRows.length === 0) continue;
        const itemID = itemRows[0].ItemID;

        await db.query(
          `INSERT INTO OrderItem (OrderID, ItemID, Price, Quantity)
           VALUES (?, ?, ?, ?)`,
          [newOrderID, itemID, item.Price, item.Quantity]
        );
      }
    }

    // --- ดึงข้อมูล Orders ใหม่จาก DB ---
    const [orderDetails] = await db.query(
      `SELECT 
         o.OrderID,
         o.Status,
         c.Name AS ReceiverName,
         c.Phone AS ReceiverPhone,
         ra.AddText AS ReceiverAddress,
         sa.AddText AS SenderAddress,
         si.Name AS ItemName,
         oi.Price,
         oi.Quantity
       FROM Orders o
       JOIN Client c ON o.ReceiverID = c.UserID
       JOIN Address ra ON o.Deli_AddID = ra.AddID
       JOIN Address sa ON o.Pickup_AddID = sa.AddID
       LEFT JOIN OrderItem oi ON o.OrderID = oi.OrderID
       LEFT JOIN SellerItems si ON oi.ItemID = si.ItemID
       WHERE o.OrderID = ?`,
      [newOrderID]
    );

    res.json({
      success: true,
      message: "ส่งออเดอร์ไป Rider เรียบร้อย",
      order: orderDetails,
    });
  } catch (err) {
    console.error("❌ Delivery assign error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get("/address/:addID/location", async (req, res) => {
  const addID = req.params.addID;
  try {
    const [rows] = await db.query(
      `SELECT Latitude, Longitude, AddText FROM Address WHERE AddID = ?`,
      [addID]
    );

    if (rows.length === 0)
      return res.status(404).json({ success: false, message: "ไม่พบที่อยู่" });

    // ✅ ตรงนี้แก้ให้ห่อข้อมูลใน location
    res.json({
      success: true,
      location: {
        lat: rows[0].Latitude,
        lng: rows[0].Longitude,
        address: rows[0].Address,
      },
    });
  } catch (err) {
    console.error("❌ Fetch address location error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================
// 📦 Rider API (server.js)
// =============================
// =============================
// 📦 Rider API (server.js)
// =============================

// 🔹 ดึงงานรอ Rider (Status = 1)
// app.get('/rider/orders/waiting', async (req, res) => {
//   try {
//     const [orders] = await db.query(`
//       SELECT o.OrderID, o.Status, o.SenderID, o.ReceiverID,
//              s.Name AS SenderName, r.Name AS ReceiverName,
//              a.AddText AS ReceiverAddress
//       FROM Orders o
//       LEFT JOIN Client s ON o.SenderID = s.UserID
//       LEFT JOIN Client r ON o.ReceiverID = r.UserID
//       LEFT JOIN Address a ON o.ReceiverID = a.UserID
//       WHERE o.RiderID IS NULL AND o.Status = 1
//       ORDER BY o.OrderID DESC
//     `);
//     res.json({ success: true, orders });
//   } catch (err) {
//     console.error("❌ Rider orders waiting error:", err);
//     res.status(500).json({ success: false, message: 'Database error' });
//   }
// });
app.get("/rider/orders/waiting", async (req, res) => {
  try {
    const [orders] = await db.query(`
      SELECT 
        o.OrderID, o.Status, o.SenderID, o.ReceiverID,
        se.name AS OrderName,
        s.Name AS SenderName,
        r.Name AS ReceiverName,
        a.AddText AS ReceiverAddress,
        a.Latitude AS ReceiverLat,
        a.Longitude AS ReceiverLng,
        sa.AddText AS SenderAddress,
        sa.Latitude AS SenderLat,
        sa.Longitude AS SenderLng
      FROM Orders o
      LEFT JOIN Client s ON o.SenderID = s.UserID
      LEFT JOIN Address sa ON s.UserID = sa.UserID
      LEFT JOIN Client r ON o.ReceiverID = r.UserID
      LEFT JOIN Address a ON r.UserID = a.UserID
      LEFT JOIN SellerItems se ON o.ItemID = se.ItemID
      WHERE o.RiderID IS NULL AND o.Status = 1 AND o.Deli_AddID IS NOT NULL
      ORDER BY o.OrderID DESC
    `);

    res.json({ success: true, orders });
  } catch (err) {
    console.error("❌ Rider orders waiting error:", err);
    res.status(500).json({ success: false, message: "Database error" });
  }
});

// 🔹 ดึงงานของ Rider (Status 2, 3, 4)
// app.get('/rider/orders/:riderId', async (req, res) => {
//   const { riderId } = req.params;
//   try {
//     const [orders] = await db.query(`
//       SELECT o.OrderID, o.Status, o.SenderID, o.ReceiverID,
//              s.Name AS SenderName, r.Name AS ReceiverName,
//              a.AddText AS ReceiverAddress
//       FROM Orders o
//       LEFT JOIN Client s ON o.SenderID = s.UserID
//       LEFT JOIN Client r ON o.ReceiverID = r.UserID
//       LEFT JOIN Address a ON o.ReceiverID = a.UserID
//       WHERE o.RiderID = ? AND o.Status BETWEEN 2 AND 4
//       ORDER BY o.OrderID DESC
//     `, [riderId]);

//     res.json({ success: true, orders });
//   } catch (err) {
//     console.error("❌ Rider orders fetch error:", err);
//     res.status(500).json({ success: false, message: 'Database error' });
//   }
// });
app.get("/rider/orders/:riderId", async (req, res) => {
  const { riderId } = req.params;
  try {
    const [orders] = await db.query(
      `
      SELECT 
        o.OrderID, o.Status, o.SenderID, o.ReceiverID,
        se.name AS OrderName,
        s.Name AS SenderName,
        r.Name AS ReceiverName,
        a.AddText AS ReceiverAddress,
        a.Latitude AS ReceiverLat,
        a.Longitude AS ReceiverLng,
        sa.AddText AS SenderAddress,
        sa.Latitude AS SenderLat,
        sa.Longitude AS SenderLng
      FROM Orders o
      LEFT JOIN Client s ON o.SenderID = s.UserID
      LEFT JOIN Address sa ON s.UserID = sa.UserID
      LEFT JOIN Client r ON o.ReceiverID = r.UserID
      LEFT JOIN Address a ON r.UserID = a.UserID
      LEFT JOIN SellerItems se ON o.ItemID = se.ItemID
      WHERE o.RiderID = ? AND o.Status BETWEEN 2 AND 4
      ORDER BY o.OrderID DESC
    `,
      [riderId]
    );

    res.json({ success: true, orders });
  } catch (err) {
    console.error("❌ /rider/orders/:riderId error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ----------------- UPLOAD & VIEW ORDER IMAGE -----------------

// 🔹 อัปโหลดรูปภาพสินค้า (Rider อัปโหลดหลังจัดส่ง)
app.put(
  "/rider/order/upload-image/:orderId",
  upload.single("image"),
  async (req, res) => {
    const { orderId } = req.params;
    try {
      if (!req.file) {
        return res
          .status(400)
          .json({ success: false, message: "ไม่พบไฟล์ภาพ" });
      }

      // แปลง buffer เป็น base64 แล้วบันทึกลง DB
      const imageBase64 = req.file.buffer.toString("base64");
      await db.query("UPDATE Orders SET Image = ? WHERE OrderID = ?", [
        imageBase64,
        orderId,
      ]);

      res.json({ success: true, message: "อัปโหลดรูปภาพสำเร็จ" });
    } catch (err) {
      console.error("❌ Upload image error:", err);
      res.status(500).json({ success: false, message: "Server error" });
    }
  }
);

// 🔹 ดึงรูปภาพของออเดอร์
app.get("/rider/order/image/:orderId", async (req, res) => {
  const { orderId } = req.params;
  try {
    const [rows] = await db.query(
      "SELECT Image FROM Orders WHERE OrderID = ?",
      [orderId]
    );
    if (rows.length === 0 || !rows[0].Image) {
      return res.status(404).json({ success: false, message: "ไม่พบรูปภาพ" });
    }

    const imageBase64 = rows[0].Image;
    const img = Buffer.from(imageBase64, "base64");

    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": img.length,
    });
    res.end(img);
  } catch (err) {
    console.error("❌ Get image error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// // 🔹 รับงาน (เปลี่ยน Status = 2)
// app.put('/order/assign/:orderId', async (req, res) => {
//   const { orderId } = req.params;
//   const { riderId } = req.body; // ลบ deliAddId ออก

//   if (!riderId) {
//     return res.status(400).json({ success: false, message: 'ต้องระบุ RiderID' });
//   }

//   try {
//     const [result] = await db.query(
//       'UPDATE Orders SET RiderID = ?, Status = 2 WHERE OrderID = ? AND Status = 1',
//       [riderId, orderId]
//     );

//     if (result.affectedRows === 0) {
//       return res.status(404).json({ success: false, message: 'Order ไม่พร้อมรับงาน' });
//     }

//     res.json({ success: true, message: 'รับงานสำเร็จ' });
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด' });
//   }
// });
// 🔹 รับงาน (เปลี่ยน Status = 2) พร้อมเช็คว่ามีงานค้างอยู่หรือไม่
app.put("/order/assign/:orderId", async (req, res) => {
  const { orderId } = req.params;
  const { riderId } = req.body;

  if (!riderId) {
    return res
      .status(400)
      .json({ success: false, message: "ต้องระบุ RiderID" });
  }

  try {
    // เช็คว่ามีงานของ Rider นี้ที่ยังไม่ปิด (Status != 4) หรือไม่
    const [existingOrders] = await db.query(
      "SELECT OrderID FROM Orders WHERE RiderID = ? AND Status != 4",
      [riderId]
    );

    if (existingOrders.length > 0) {
      return res.status(400).json({
        success: false,
        message: "คุณยังมีงานที่กำลังทำอยู่ กรุณาปิดงานก่อนรับงานใหม่",
      });
    }

    // รับงานได้ปกติ (Status = 1 -> 2)
    const [result] = await db.query(
      "UPDATE Orders SET RiderID = ?, Status = 2 WHERE OrderID = ? AND Status = 1",
      [riderId, orderId]
    );

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Order ไม่พร้อมรับงาน" });
    }

    res.json({ success: true, message: "รับงานสำเร็จ" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาด" });
  }
});

// 🔹 กำลังจัดส่ง (Status = 3)
app.put("/rider/order/delivering/:orderId", async (req, res) => {
  const { orderId } = req.params;
  try {
    await db.query("UPDATE Orders SET Status = 3 WHERE OrderID = ?", [orderId]);
    res.json({ success: true, message: "กำลังจัดส่ง" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Database error" });
  }
});

// 🔹 ปิดงาน / จัดส่งสำเร็จ (Status = 4)
app.put("/rider/order/complete/:orderId", async (req, res) => {
  const { orderId } = req.params;
  try {
    await db.query("UPDATE Orders SET Status = 4 WHERE OrderID = ?", [orderId]);
    res.json({ success: true, message: "จัดส่งสำเร็จ/ปิดงาน" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Database error" });
  }
});

// 🔹 อัปเดตตำแหน่ง Rider
app.put("/rider/:id/location", async (req, res) => {
  const riderId = req.params.id;
  const { Latitude, Longitude, Status } = req.body;

  try {
    await db.query(
      "UPDATE Rider SET Latitude=?, Longitude=?, Status=? WHERE RiderID=?",
      [Latitude, Longitude, Status, riderId]
    );
    res.json({ success: true, message: "Location updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put("/rider/order/accept/:orderId", async (req, res) => {
  const { orderId } = req.params;
  const { RiderID, Deli_AddID } = req.body;

  if (!RiderID || !Deli_AddID) {
    return res
      .status(400)
      .json({ success: false, message: "ต้องระบุ RiderID และ Deli_AddID" });
  }

  try {
    const [result] = await db.query(
      "UPDATE Orders SET RiderID=?, Deli_AddID=?, Status=2 WHERE OrderID=? AND Status=1",
      [RiderID, Deli_AddID, orderId]
    );

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Order ไม่พร้อมรับงาน" });
    }

    res.json({ success: true, message: "รับงานสำเร็จ" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "เกิดข้อผิดพลาด" });
  }
});

// ✅ ดึงพิกัดของผู้ส่งตาม OrderID
app.get("/order/:orderID/sender-location", async (req, res) => {
  const orderID = req.params.orderID;
  try {
    const [rows] = await db.query(
      `
      SELECT 
        s.AddID, s.Latitude, s.Longitude, s.AddText
      FROM Orders o
      JOIN Address s ON o.SenderID = s.AddID
      WHERE o.OrderID = ?
      `,
      [orderID]
    );

    if (rows.length === 0)
      return res.status(404).json({ success: false, message: "ไม่พบข้อมูลผู้ส่ง" });

    res.json({
      success: true,
      sender: {
        lat: rows[0].Latitude,
        lng: rows[0].Longitude,
        address: rows[0].AddText,
      },
    });
  } catch (err) {
    console.error("❌ Fetch sender location error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ✅ ดึงพิกัดของผู้รับตาม OrderID
app.get("/order/:orderID/receiver-location", async (req, res) => {
  const orderID = req.params.orderID;
  try {
    const [rows] = await db.query(
      `
      SELECT 
        r.AddID, r.Latitude, r.Longitude, r.AddText
      FROM Orders o
      JOIN Address r ON o.ReceiverID = r.AddID
      WHERE o.OrderID = ?
      `,
      [orderID]
    );

    if (rows.length === 0)
      return res.status(404).json({ success: false, message: "ไม่พบข้อมูลผู้รับ" });

    res.json({
      success: true,
      receiver: {
        lat: rows[0].Latitude,
        lng: rows[0].Longitude,
        address: rows[0].AddText,
      },
    });
  } catch (err) {
    console.error("❌ Fetch receiver location error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});


var ip = "0.0.0.0";
var ips = os.networkInterfaces();
Object.keys(ips).forEach(function (_interface) {
  ips[_interface].forEach(function (_dev) {
    if (_dev.family === "IPv4" && !_dev.internal) ip = _dev.address;
  });
});

// app.listen(port, () => {
//   console.log(`Database API listening at http://${ip}:${port}`);
// });

app.listen(PORT, () => {
  console.log(`✅ Mydatabase API listening at http://localhost:${PORT}`);
});
