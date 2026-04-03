const express = require("express");
const pool = require("./db"); // Database connection
const cors = require("cors");
const multer = require("multer");
const xlsx = require("xlsx");

const app = express();

// Middleware
app.use(express.json());
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// Handle preflight requests - Fixed wildcard route
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.sendStatus(200);
  } else {
    next();
  }
});

// Logging middleware - har request ko log karega
app.use((req, res, next) => {
  console.log(`\n📥 ${req.method} ${req.path}`);
  console.log('Time:', new Date().toLocaleTimeString());
  console.log('Origin:', req.headers.origin);
  console.log('User-Agent:', req.headers['user-agent']);
  if (req.method === 'DELETE') {
    console.log('🚨 DELETE request detected!');
    console.log('Full URL:', req.url);
    console.log('Params:', req.params);
  }
  next();
});

// Multer configuration for file upload
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

// Helper function to generate unique batch ID
function generateBatchId() {
  return `BATCH-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

// LOGIN API
app.post("/api/login", async (req, res) => {
  console.log("✅ Login API called");
  const { email, password } = req.body;
  console.log("Email:", email);

  // Check if fields are missing
  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: "Email and password are required",
    });
  }

  try {
    const result = await pool.query(
      "SELECT * FROM registeredusers WHERE email = $1",
      [email]
    );

    // If user not found
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Get the user record from database
    const user = result.rows[0];

    // Validate password
    if (user && user.password === password && user.email === email) {
      // Check if user is admin
      const isAdmin = email === "incitegravity@gmail.com";
      return res.status(200).json({
        success: true,
        message: "Login successfully!",
        name: user.name,
        email: user.email,
        role: isAdmin ? "ADMIN" : "USER",
        user_id: user.id,
        location_id: user.location_id || null, // ✅ Add location_id
      });
    }

    // if invalid credentials
    return res.status(401).json({
      success: false,
      message: "Invalid email or password",
    });
  } catch (error) {
    console.error("❌ Error during login:", error.message);
    res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
    });
  }
});

// PARSE EXCEL API (Preview only - no database insert)
app.post("/api/parse-excel", upload.single("file"), async (req, res) => {
  console.log("✅ Parse Excel API called");
  
  try {
    if (!req.file) {
      console.log("❌ No file uploaded");
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file",
      });
    }

    console.log("📄 File received:", req.file.originalname, `(${req.file.size} bytes)`);

    // Read Excel file from buffer
    const workbook = xlsx.read(req.file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    console.log("📊 Sheet name:", sheetName);
    
    const sheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(sheet);

    console.log("📋 Rows parsed:", data.length);

    if (data.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Excel file is empty",
      });
    }

    // Parse and format data (no database insert)
    const items = data.map((row, index) => ({
      id: index + 1,
      item_name: row.item_name || row.Item_Name || row['Item Name'] || row.ItemName,
      category: row.category || row.Category,
    }));

    console.log("✅ Preview generated:", items.length, "items");
    console.log("Sample item:", items[0]);

    return res.status(200).json({
      success: true,
      message: `Parsed ${items.length} items`,
      items: items,
    });
  } catch (error) {
    console.error("❌ Error parsing Excel:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error parsing Excel file",
      error: error.message,
    });
  }
});

// UPLOAD ITEMS TO DATABASE (after preview) - WITH DUPLICATE CHECK
app.post("/api/upload-items", async (req, res) => {
  console.log("✅ Upload Items API called");
  
  try {
    const { items } = req.body;
    
    console.log("📦 Items received:", items ? items.length : 0);

    if (!items || items.length === 0) {
      console.log("❌ No items to upload");
      return res.status(400).json({
        success: false,
        message: "No items to upload",
      });
    }

    console.log("Sample item:", items[0]);

    let insertedCount = 0;
    let duplicateCount = 0;
    let errors = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        if (!item.item_name || !item.category) {
          errors.push({
            row: i + 1,
            error: "Missing item_name or category",
          });
          continue;
        }

        // Check if item already exists
        const checkResult = await pool.query(
          "SELECT * FROM item_master WHERE LOWER(item_name) = LOWER($1) AND LOWER(category) = LOWER($2)",
          [item.item_name, item.category]
        );

        if (checkResult.rows.length > 0) {
          console.log(`⚠️ Duplicate found: ${item.item_name}`);
          duplicateCount++;
          continue; // Skip this item
        }

        await pool.query(
          "INSERT INTO item_master (item_name, category) VALUES ($1, $2)",
          [item.item_name, item.category]
        );
        insertedCount++;
      } catch (error) {
        console.error(`❌ Error inserting row ${i + 1}:`, error.message);
        errors.push({
          row: i + 1,
          error: error.message,
        });
      }
    }

    console.log(`✅ Inserted ${insertedCount} items, ${duplicateCount} duplicates skipped`);

    return res.status(200).json({
      success: true,
      message: `Successfully uploaded ${insertedCount} items. ${duplicateCount} duplicates skipped.`,
      insertedCount: insertedCount,
      duplicateCount: duplicateCount,
      errors: errors.length > 0 ? errors : null,
    });
  } catch (error) {
    console.error("❌ Error uploading items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error uploading items",
      error: error.message,
    });
  }
});


// ==================== ITEM MASTER CRUD APIs ====================

// CREATE - Add single item
app.post("/api/add-item", async (req, res) => {
  console.log("✅ Add Item API called");
  
  try {
    const { item_name, category } = req.body;
    
    console.log("📦 Item:", item_name, "Category:", category);

    if (!item_name || item_name.trim() === "" || !category || category.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Item name and category are required",
      });
    }

    // Check if item already exists
    const checkResult = await pool.query(
      "SELECT * FROM item_master WHERE LOWER(item_name) = LOWER($1) AND LOWER(category) = LOWER($2)",
      [item_name, category]
    );

    if (checkResult.rows.length > 0) {
      console.log(`⚠️ Duplicate item: ${item_name}`);
      return res.status(409).json({
        success: false,
        message: "Item already exists in this category",
      });
    }

    // Insert new item
    const result = await pool.query(
      "INSERT INTO item_master (item_name, category) VALUES ($1, $2) RETURNING *",
      [item_name, category]
    );

    console.log("✅ Item added:", result.rows[0]);

    return res.status(201).json({
      success: true,
      message: "Item added successfully",
      item: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error adding item:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error adding item",
      error: error.message,
    });
  }
});

// READ - Get single item by ID
app.get("/api/get-item/:id", async (req, res) => {
  console.log("✅ Get Item by ID API called");
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      "SELECT * FROM item_master WHERE id = $1",
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }
    
    console.log("📦 Item found:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      item: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error fetching item:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching item",
      error: error.message,
    });
  }
});

// UPDATE - Update item by ID
app.put("/api/update-item/:id", async (req, res) => {
  console.log("✅ Update Item API called");
  try {
    const { id } = req.params;
    const { item_name, category } = req.body;
    
    if (!item_name || item_name.trim() === "" || !category || category.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Item name and category are required",
      });
    }

    // Check if item exists
    const checkExist = await pool.query(
      "SELECT * FROM item_master WHERE id = $1",
      [id]
    );

    if (checkExist.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    // Check if new name+category already exists (excluding current record)
    const checkDuplicate = await pool.query(
      "SELECT * FROM item_master WHERE LOWER(item_name) = LOWER($1) AND LOWER(category) = LOWER($2) AND id != $3",
      [item_name, category, id]
    );

    if (checkDuplicate.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Item with this name and category already exists",
      });
    }

    // Update item
    const result = await pool.query(
      "UPDATE item_master SET item_name = $1, category = $2 WHERE id = $3 RETURNING *",
      [item_name, category, id]
    );
    
    console.log("✅ Item updated:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Item updated successfully",
      item: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error updating item:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error updating item",
      error: error.message,
    });
  }
});

// DELETE - Delete item by ID
app.delete("/api/delete-item/:id", async (req, res) => {
  console.log("✅ Delete Item API called");
  try {
    const { id } = req.params;
    
    console.log("🔍 Deleting item with ID:", id, "Type:", typeof id);
    
    // Check if item exists
    const checkExist = await pool.query(
      "SELECT * FROM item_master WHERE id = $1",
      [parseInt(id)]
    );

    if (checkExist.rows.length === 0) {
      console.log("❌ Item not found with ID:", id);
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    console.log("✅ Item found:", checkExist.rows[0]);

    // Delete item
    const deleteResult = await pool.query(
      "DELETE FROM item_master WHERE id = $1 RETURNING *",
      [parseInt(id)]
    );
    
    console.log(`✅ Item deleted:`, deleteResult.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Item deleted successfully",
      deletedItem: deleteResult.rows[0],
    });
  } catch (error) {
    console.error("❌ Error deleting item:", error.message);
    console.error("Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error deleting item",
      error: error.message,
    });
  }
});

// EXCEL UPLOAD API FOR ITEM MASTER (Direct upload)
app.post("/api/upload-excel-json", upload.single("file"), async (req, res) => {
  console.log("✅ Direct Excel Upload API called");
  
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file",
      });
    }

    console.log("📄 File received:", req.file.originalname);

    // Read Excel file from buffer
    const workbook = xlsx.read(req.file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(sheet);

    if (data.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Excel file is empty",
      });
    }

    // Insert data into item_master table
    let insertedCount = 0;
    let errors = [];

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      try {
        const itemName = row.item_name || row.Item_Name || row['Item Name'] || row.ItemName;
        const category = row.category || row.Category;

        if (!itemName || !category) {
          errors.push({
            row: i + 1,
            data: row,
            error: "Missing item_name or category",
          });
          continue;
        }

        await pool.query(
          "INSERT INTO item_master (item_name, category) VALUES ($1, $2)",
          [itemName, category]
        );
        insertedCount++;
      } catch (error) {
        errors.push({
          row: i + 1,
          data: row,
          error: error.message,
        });
      }
    }

    console.log(`✅ Inserted ${insertedCount} items`);

    return res.status(200).json({
      success: true,
      message: `Successfully uploaded ${insertedCount} records`,
      totalRows: data.length,
      insertedCount: insertedCount,
      errors: errors.length > 0 ? errors : null,
    });
  } catch (error) {
    console.error("❌ Error uploading Excel:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error processing Excel file",
      error: error.message,
    });
  }
});

// ==================== LOCATION MASTER APIs ====================

// PARSE EXCEL API FOR LOCATION MASTER (Preview only)
app.post("/api/parse-excel-location", upload.single("file"), async (req, res) => {
  console.log("✅ Parse Excel Location API called");
  
  try {
    if (!req.file) {
      console.log("❌ No file uploaded");
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file",
      });
    }

    console.log("📄 File received:", req.file.originalname, `(${req.file.size} bytes)`);

    // Read Excel file from buffer
    const workbook = xlsx.read(req.file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    console.log("📊 Sheet name:", sheetName);
    
    const sheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(sheet);

    console.log("📋 Rows parsed:", data.length);

    if (data.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Excel file is empty",
      });
    }

    // Parse and format location data (only location_name)
    const items = data.map((row, index) => ({
      id: index + 1,
      location_name: row.location_name || row.Location_Name || row['Location Name'] || row.LocationName,
    }));

    console.log("✅ Preview generated:", items.length, "locations");
    console.log("Sample location:", items[0]);

    return res.status(200).json({
      success: true,
      message: `Parsed ${items.length} locations`,
      items: items,
    });
  } catch (error) {
    console.error("❌ Error parsing Excel:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error parsing Excel file",
      error: error.message,
    });
  }
});

// UPLOAD LOCATIONS TO DATABASE (after preview) - WITH DUPLICATE CHECK
app.post("/api/upload-locations", async (req, res) => {
  console.log("✅ Upload Locations API called");
  
  try {
    const { items } = req.body;
    
    console.log("📦 Locations received:", items ? items.length : 0);

    if (!items || items.length === 0) {
      console.log("❌ No locations to upload");
      return res.status(400).json({
        success: false,
        message: "No locations to upload",
      });
    }

    console.log("Sample location:", items[0]);

    let insertedCount = 0;
    let duplicateCount = 0;
    let errors = [];

    for (let i = 0; i < items.length; i++) {
      const location = items[i];
      try {
        if (!location.location_name) {
          errors.push({
            row: i + 1,
            error: "Missing location_name",
          });
          continue;
        }

        // Check if location already exists
        const checkResult = await pool.query(
          "SELECT * FROM location_master WHERE LOWER(location_name) = LOWER($1)",
          [location.location_name]
        );

        if (checkResult.rows.length > 0) {
          console.log(`⚠️ Duplicate found: ${location.location_name}`);
          duplicateCount++;
          continue; // Skip this location
        }

        await pool.query(
          "INSERT INTO location_master (location_name) VALUES ($1)",
          [location.location_name]
        );
        insertedCount++;
      } catch (error) {
        console.error(`❌ Error inserting row ${i + 1}:`, error.message);
        errors.push({
          row: i + 1,
          error: error.message,
        });
      }
    }

    console.log(`✅ Inserted ${insertedCount} locations, ${duplicateCount} duplicates skipped`);

    return res.status(200).json({
      success: true,
      message: `Successfully uploaded ${insertedCount} locations. ${duplicateCount} duplicates skipped.`,
      insertedCount: insertedCount,
      duplicateCount: duplicateCount,
      errors: errors.length > 0 ? errors : null,
    });
  } catch (error) {
    console.error("❌ Error uploading locations:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error uploading locations",
      error: error.message,
    });
  }
});

// CREATE - Add single location
app.post("/api/add-location", async (req, res) => {
  console.log("✅ Add Location API called");
  
  try {
    const { location_name } = req.body;
    
    console.log("📍 Location name:", location_name);

    if (!location_name || location_name.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Location name is required",
      });
    }

    // Check if location already exists
    const checkResult = await pool.query(
      "SELECT * FROM location_master WHERE LOWER(location_name) = LOWER($1)",
      [location_name]
    );

    if (checkResult.rows.length > 0) {
      console.log(`⚠️ Duplicate location: ${location_name}`);
      return res.status(409).json({
        success: false,
        message: "Location already exists",
      });
    }

    // Insert new location
    const result = await pool.query(
      "INSERT INTO location_master (location_name) VALUES ($1) RETURNING *",
      [location_name]
    );

    console.log("✅ Location added:", result.rows[0]);

    return res.status(201).json({
      success: true,
      message: "Location added successfully",
      location: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error adding location:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error adding location",
      error: error.message,
    });
  }
});

// READ - Get all locations
app.get("/api/get-locations", async (req, res) => {
  console.log("✅ Get Locations API called");
  try {
    const result = await pool.query(
      "SELECT * FROM location_master ORDER BY id ASC"
    );
    
    console.log(`📋 Found ${result.rows.length} locations`);
    
    return res.status(200).json({
      success: true,
      items: result.rows,
    });
  } catch (error) {
    console.error("❌ Error fetching locations:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching locations",
      error: error.message,
    });
  }
});

// READ - Get single location by ID
app.get("/api/get-location/:id", async (req, res) => {
  console.log("✅ Get Location by ID API called");
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }
    
    console.log("📍 Location found:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      location: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error fetching location:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching location",
      error: error.message,
    });
  }
});

// UPDATE - Update location by ID
app.put("/api/update-location/:id", async (req, res) => {
  console.log("✅ Update Location API called");
  try {
    const { id } = req.params;
    const { location_name } = req.body;
    
    if (!location_name || location_name.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Location name is required",
      });
    }

    // Check if location exists
    const checkExist = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [id]
    );

    if (checkExist.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }

    // Check if new name already exists (excluding current record)
    const checkDuplicate = await pool.query(
      "SELECT * FROM location_master WHERE LOWER(location_name) = LOWER($1) AND id != $2",
      [location_name, id]
    );

    if (checkDuplicate.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Location name already exists",
      });
    }

    // Update location
    const result = await pool.query(
      "UPDATE location_master SET location_name = $1 WHERE id = $2 RETURNING *",
      [location_name, id]
    );
    
    console.log("✅ Location updated:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Location updated successfully",
      location: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error updating location:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error updating location",
      error: error.message,
    });
  }
});

// DELETE - Delete location by ID
app.delete("/api/delete-location/:id", async (req, res) => {
  console.log("✅ Delete Location API called");
  try {
    const { id } = req.params;
    
    console.log("🔍 Deleting location with ID:", id, "Type:", typeof id);
    
    // Check if location exists
    const checkExist = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [parseInt(id)]
    );

    if (checkExist.rows.length === 0) {
      console.log("❌ Location not found with ID:", id);
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }

    console.log("✅ Location found:", checkExist.rows[0]);

    // Delete location
    const deleteResult = await pool.query(
      "DELETE FROM location_master WHERE id = $1 RETURNING *",
      [parseInt(id)]
    );
    
    console.log(`✅ Location deleted:`, deleteResult.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Location deleted successfully",
      deletedLocation: deleteResult.rows[0],
    });
  } catch (error) {
    console.error("❌ Error deleting location:", error.message);
    console.error("Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error deleting location",
      error: error.message,
    });
  }
});
// ==================== GET APIs ====================

// GET ITEMS FROM DATABASE
app.get("/api/get-items", async (req, res) => {
  console.log("✅ Get Items API called");
  try {
    const result = await pool.query(
      "SELECT * FROM item_master ORDER BY id ASC"
    );
    
    console.log(`📋 Found ${result.rows.length} items`);
    
    return res.status(200).json({
      success: true,
      items: result.rows,
    });
  } catch (error) {
    console.error("❌ Error fetching items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching items",
      error: error.message,
    });
  }
});

// ==================== WEB TEST PAGE ====================

// Serve a test HTML page for debugging
app.get("/test-delete", (req, res) => {
  const html = `
<!DOCTYPE html>
<html>
<head>
    <title>Delete User Test</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; }
        .container { max-width: 600px; margin: 0 auto; }
        .user-card { border: 1px solid #ddd; padding: 10px; margin: 10px 0; border-radius: 5px; }
        .btn { padding: 8px 16px; margin: 5px; border: none; border-radius: 4px; cursor: pointer; }
        .btn-delete { background: #dc3545; color: white; }
        .btn-test { background: #007bff; color: white; }
        .result { margin: 10px 0; padding: 10px; border-radius: 4px; }
        .success { background: #d4edda; color: #155724; }
        .error { background: #f8d7da; color: #721c24; }
    </style>
</head>
<body>
    <div class="container">
        <h1>User Delete Test Page</h1>
        
        <div id="users-list">
            <p>Loading users...</p>
        </div>
        
        <div id="result"></div>
        
        <h3>Manual Test</h3>
        <input type="number" id="userId" placeholder="Enter User ID" value="3">
        <button class="btn btn-delete" onclick="deleteUserDELETE()">Delete (DELETE Method)</button>
        <button class="btn btn-delete" onclick="deleteUserPOST()">Delete (POST Method)</button>
        <button class="btn btn-test" onclick="testConnection()">Test Connection</button>
    </div>

    <script>
        const API_BASE = 'http://localhost:3000';
        
        // Load users on page load
        window.onload = function() {
            loadUsers();
        };
        
        function showResult(message, isSuccess = true) {
            const resultDiv = document.getElementById('result');
            resultDiv.innerHTML = '<div class="result ' + (isSuccess ? 'success' : 'error') + '">' + message + '</div>';
        }
        
        async function loadUsers() {
            try {
                const response = await fetch(API_BASE + '/api/users');
                const data = await response.json();
                
                if (data.success) {
                    let html = '<h3>Available Users:</h3>';
                    data.users.forEach(user => {
                        html += '<div class="user-card">';
                        html += '<strong>ID: ' + user.id + '</strong> - ' + user.name + ' (' + user.email + ')';
                        html += '<button class="btn btn-delete" onclick="deleteUser(' + user.id + ', \\'DELETE\\')">DELETE</button>';
                        html += '<button class="btn btn-delete" onclick="deleteUser(' + user.id + ', \\'POST\\')">POST</button>';
                        html += '</div>';
                    });
                    document.getElementById('users-list').innerHTML = html;
                } else {
                    document.getElementById('users-list').innerHTML = '<p>Error loading users: ' + data.message + '</p>';
                }
            } catch (error) {
                document.getElementById('users-list').innerHTML = '<p>Network error: ' + error.message + '</p>';
            }
        }
        
        async function deleteUser(userId, method) {
            try {
                let url, options;
                
                if (method === 'DELETE') {
                    url = API_BASE + '/api/users/' + userId;
                    options = {
                        method: 'DELETE',
                        headers: {
                            'Content-Type': 'application/json'
                        }
                    };
                } else {
                    url = API_BASE + '/api/users/delete/' + userId;
                    options = {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        }
                    };
                }
                
                console.log('Attempting to delete user:', userId, 'Method:', method);
                console.log('URL:', url);
                console.log('Options:', options);
                
                const response = await fetch(url, options);
                const data = await response.json();
                
                console.log('Response:', data);
                
                if (data.success) {
                    showResult('User ' + userId + ' deleted successfully using ' + method + ' method!', true);
                    loadUsers(); // Reload users list
                } else {
                    showResult('Delete failed (' + method + '): ' + data.message, false);
                }
            } catch (error) {
                console.error('Delete error:', error);
                showResult('Network error (' + method + '): ' + error.message, false);
            }
        }
        
        function deleteUserDELETE() {
            const userId = document.getElementById('userId').value;
            if (userId) {
                deleteUser(userId, 'DELETE');
            } else {
                showResult('Please enter a user ID', false);
            }
        }
        
        function deleteUserPOST() {
            const userId = document.getElementById('userId').value;
            if (userId) {
                deleteUser(userId, 'POST');
            } else {
                showResult('Please enter a user ID', false);
            }
        }
        
        async function testConnection() {
            try {
                const response = await fetch(API_BASE + '/api/debug/users');
                const data = await response.json();
                
                if (data.success) {
                    showResult('Connection test successful! Found ' + data.users.length + ' users.', true);
                } else {
                    showResult('Connection test failed: ' + data.message, false);
                }
            } catch (error) {
                showResult('Connection test error: ' + error.message, false);
            }
        }
    </script>
</body>
</html>
  `;
  
  res.send(html);
});

// ==================== STOCK MANAGEMENT APIs ====================

// GET STOCK - Get all stock with item details
app.get("/api/stock", async (req, res) => {
  console.log("✅ Get Stock API called");
  
  try {
    const result = await pool.query(`
      SELECT 
        s.id,
        s.item_id,
        s.quantity,
        s.created_at,
        s.updated_at,
        im.item_name,
        im.category
      FROM stock s
      LEFT JOIN item_master im ON s.item_id = im.id
      ORDER BY s.updated_at DESC
    `);
    
    console.log(`📦 Found ${result.rows.length} stock records`);
    
    return res.status(200).json({
      success: true,
      stock: result.rows,
      count: result.rows.length,
    });
  } catch (error) {
    console.error("❌ Error fetching stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching stock",
      error: error.message,
    });
  }
});

// ADD STOCK - Add new stock or update existing
app.post("/api/stock", async (req, res) => {
  console.log("✅ Add Stock API called");
  
  try {
    const { item_id, quantity } = req.body;
    
    console.log("📦 Stock data:", { item_id, quantity });

    // Validation
    if (!item_id || quantity === undefined || quantity === null) {
      return res.status(400).json({
        success: false,
        message: "item_id and quantity are required",
      });
    }

    if (quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity cannot be negative",
      });
    }

    // Check if item exists
    const itemCheck = await pool.query(
      "SELECT * FROM item_master WHERE id = $1",
      [item_id]
    );

    if (itemCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Item not found",
      });
    }

    // Check if stock record already exists
    const existingStock = await pool.query(
      "SELECT * FROM stock WHERE item_id = $1",
      [item_id]
    );

    let result;
    if (existingStock.rows.length > 0) {
      // Update existing stock
      const currentQuantity = existingStock.rows[0].quantity;
      const newQuantity = parseInt(currentQuantity) + parseInt(quantity);
      
      result = await pool.query(
        "UPDATE stock SET quantity = $1, updated_at = NOW() WHERE item_id = $2 RETURNING *",
        [newQuantity, item_id]
      );
      
      console.log(`✅ Stock updated: ${currentQuantity} + ${quantity} = ${newQuantity}`);
    } else {
      // Insert new stock record
      result = await pool.query(
        "INSERT INTO stock(item_id, quantity, created_at, updated_at) VALUES($1, $2, NOW(), NOW()) RETURNING *",
        [item_id, quantity]
      );
      
      console.log(`✅ New stock record created with quantity: ${quantity}`);
    }

    return res.status(201).json({
      success: true,
      message: existingStock.rows.length > 0 ? "Stock updated successfully" : "Stock added successfully",
      stock: result.rows[0],
    });
    
  } catch (error) {
    console.error("❌ Error adding stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error adding stock",
      error: error.message,
    });
  }
});

// UPDATE STOCK - Update stock quantity
app.put("/api/stock/:id", async (req, res) => {
  console.log("✅ Update Stock API called");
  
  try {
    const { id } = req.params;
    const { quantity } = req.body;
    
    if (quantity === undefined || quantity === null) {
      return res.status(400).json({
        success: false,
        message: "Quantity is required",
      });
    }

    if (quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity cannot be negative",
      });
    }

    // Check if stock record exists
    const checkExist = await pool.query(
      "SELECT * FROM stock WHERE id = $1",
      [id]
    );

    if (checkExist.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Stock record not found",
      });
    }

    // Update stock
    const result = await pool.query(
      "UPDATE stock SET quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
      [quantity, id]
    );
    
    console.log("✅ Stock updated:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Stock updated successfully",
      stock: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error updating stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error updating stock",
      error: error.message,
    });
  }
});

// DELETE STOCK - Remove stock record
app.delete("/api/stock/:id", async (req, res) => {
  console.log("✅ Delete Stock API called");
  
  try {
    const { id } = req.params;
    
    // Check if stock record exists
    const checkExist = await pool.query(
      "SELECT * FROM stock WHERE id = $1",
      [parseInt(id)]
    );

    if (checkExist.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Stock record not found",
      });
    }

    // Delete stock record
    const deleteResult = await pool.query(
      "DELETE FROM stock WHERE id = $1 RETURNING *",
      [parseInt(id)]
    );
    
    console.log(`✅ Stock deleted:`, deleteResult.rows[0]);
    
    return res.status(200).json({
      success: true,
      message: "Stock record deleted successfully",
      deleted_stock: deleteResult.rows[0],
    });
  } catch (error) {
    console.error("❌ Error deleting stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error deleting stock",
      error: error.message,
    });
  }
});

// GET STOCK BY ITEM - Get stock for specific item
app.get("/api/stock/item/:item_id", async (req, res) => {
  console.log("✅ Get Stock by Item API called");
  
  try {
    const { item_id } = req.params;
    
    const result = await pool.query(`
      SELECT 
        s.id,
        s.item_id,
        s.quantity,
        s.created_at,
        s.updated_at,
        im.item_name,
        im.category
      FROM stock s
      LEFT JOIN item_master im ON s.item_id = im.id
      WHERE s.item_id = $1
    `, [item_id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Stock not found for this item",
      });
    }
    
    console.log(`📦 Stock found for item ${item_id}:`, result.rows[0]);
    
    return res.status(200).json({
      success: true,
      stock: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error fetching stock by item:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching stock by item",
      error: error.message,
    });
  }
});

// LOW STOCK ALERT - Get items with low stock
app.get("/api/stock/low-stock", async (req, res) => {
  console.log("✅ Get Low Stock API called");
  
  try {
    const { threshold = 10 } = req.query; // Default threshold is 10
    
    const result = await pool.query(`
      SELECT 
        s.id,
        s.item_id,
        s.quantity,
        s.created_at,
        s.updated_at,
        im.item_name,
        im.category
      FROM stock s
      LEFT JOIN item_master im ON s.item_id = im.id
      WHERE s.quantity < $1
      ORDER BY s.quantity ASC
    `, [threshold]);
    
    console.log(`⚠️ Found ${result.rows.length} items with low stock (< ${threshold})`);
    
    return res.status(200).json({
      success: true,
      low_stock_items: result.rows,
      threshold: threshold,
      count: result.rows.length,
    });
  } catch (error) {
    console.error("❌ Error fetching low stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching low stock",
      error: error.message,
    });
  }
});

// STOCK SUMMARY - Get stock statistics
app.get("/api/stock/summary", async (req, res) => {
  console.log("✅ Get Stock Summary API called");
  
  try {
    // Get total items in stock
    const totalItems = await pool.query("SELECT COUNT(*) as count FROM stock");
    
    // Get total quantity
    const totalQuantity = await pool.query("SELECT SUM(quantity) as total FROM stock");
    
    // Get low stock count (< 10)
    const lowStockCount = await pool.query("SELECT COUNT(*) as count FROM stock WHERE quantity < 10");
    
    // Get out of stock count (= 0)
    const outOfStockCount = await pool.query("SELECT COUNT(*) as count FROM stock WHERE quantity = 0");
    
    // Get categories with stock
    const categoriesWithStock = await pool.query(`
      SELECT 
        im.category,
        COUNT(*) as items_count,
        SUM(s.quantity) as total_quantity
      FROM stock s
      LEFT JOIN item_master im ON s.item_id = im.id
      WHERE im.category IS NOT NULL
      GROUP BY im.category
      ORDER BY total_quantity DESC
    `);
    
    const summary = {
      total_items: parseInt(totalItems.rows[0].count),
      total_quantity: parseInt(totalQuantity.rows[0].total || 0),
      low_stock_items: parseInt(lowStockCount.rows[0].count),
      out_of_stock_items: parseInt(outOfStockCount.rows[0].count),
      categories: categoriesWithStock.rows
    };
    
    console.log("📊 Stock summary generated:", summary);
    
    return res.status(200).json({
      success: true,
      summary: summary,
    });
  } catch (error) {
    console.error("❌ Error fetching stock summary:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching stock summary",
      error: error.message,
    });
  }
});

// BULK UPDATE STOCK - Update multiple stock records
app.post("/api/stock/bulk-update", async (req, res) => {
  console.log("✅ Bulk Update Stock API called");
  
  try {
    const { stock_updates } = req.body;
    
    if (!stock_updates || !Array.isArray(stock_updates) || stock_updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: "stock_updates array is required",
      });
    }

    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      let updatedCount = 0;
      let errors = [];
      
      for (let i = 0; i < stock_updates.length; i++) {
        const update = stock_updates[i];
        try {
          if (!update.item_id || update.quantity === undefined) {
            errors.push({
              index: i,
              error: "Missing item_id or quantity",
              data: update
            });
            continue;
          }
          
          // Check if stock exists, update or insert
          const existingStock = await client.query(
            "SELECT * FROM stock WHERE item_id = $1",
            [update.item_id]
          );
          
          if (existingStock.rows.length > 0) {
            // Update existing
            await client.query(
              "UPDATE stock SET quantity = $1, updated_at = NOW() WHERE item_id = $2",
              [update.quantity, update.item_id]
            );
          } else {
            // Insert new
            await client.query(
              "INSERT INTO stock(item_id, quantity, created_at, updated_at) VALUES($1, $2, NOW(), NOW())",
              [update.item_id, update.quantity]
            );
          }
          
          updatedCount++;
        } catch (error) {
          errors.push({
            index: i,
            error: error.message,
            data: update
          });
        }
      }
      
      await client.query('COMMIT');
      
      console.log(`✅ Bulk update completed: ${updatedCount} records updated`);
      
      return res.status(200).json({
        success: true,
        message: `Successfully updated ${updatedCount} stock records`,
        updated_count: updatedCount,
        errors: errors.length > 0 ? errors : null,
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error bulk updating stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error bulk updating stock",
      error: error.message,
    });
  }
});

// ✅ CONSUME STOCK API - Consume stock from inventory
app.post("/api/stock/consume", async (req, res) => {
  console.log("✅ Consume Stock API called");
  
  try {
    const { item_id, quantity, reason } = req.body;
    
    console.log("📉 Consuming stock:", { item_id, quantity, reason });
    
    // Validation
    if (!item_id || !quantity) {
      return res.status(400).json({
        success: false,
        message: "item_id and quantity are required"
      });
    }
    
    if (quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be greater than 0"
      });
    }
    
    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Check if stock exists
      const stockCheck = await client.query(
        "SELECT * FROM stock WHERE item_id = $1",
        [item_id]
      );
      
      if (stockCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          success: false,
          message: "Stock record not found for this item"
        });
      }
      
      const currentStock = stockCheck.rows[0];
      const stockBefore = parseInt(currentStock.quantity);
      
      // Check if enough stock available
      if (stockBefore < quantity) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: `Insufficient stock. Available: ${stockBefore}, Requested: ${quantity}`
        });
      }
      
      // Update stock - decrease
      const stockUpdate = await client.query(
        "UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE item_id = $2 RETURNING *",
        [quantity, item_id]
      );
      
      const stockAfter = parseInt(stockUpdate.rows[0].quantity);
      console.log(`✅ Stock decreased: ${stockBefore} → ${stockAfter}`);
      
      // Record movement
      await client.query(
        "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'CONSUMED', $3)",
        [item_id, 1, quantity]
      );
      
      console.log(`✅ Movement recorded: CONSUMED ${quantity} units`);
      
      await client.query('COMMIT');
      
      return res.status(200).json({
        success: true,
        message: "Stock consumed successfully",
        item_id: item_id,
        stock_before: stockBefore,
        stock_after: stockAfter,
        quantity_consumed: quantity,
        movement_recorded: true
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error consuming stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error consuming stock",
      error: error.message
    });
  }
});

// ✅ PRODUCE STOCK API - Add stock from production
app.post("/api/stock/produce", async (req, res) => {
  console.log("✅ Produce Stock API called");
  
  try {
    const { item_id, quantity, batch_number } = req.body;
    
    console.log("📈 Producing stock:", { item_id, quantity, batch_number });
    
    // Validation
    if (!item_id || !quantity) {
      return res.status(400).json({
        success: false,
        message: "item_id and quantity are required"
      });
    }
    
    if (quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be greater than 0"
      });
    }
    
    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Check if stock exists
      const stockCheck = await client.query(
        "SELECT * FROM stock WHERE item_id = $1",
        [item_id]
      );
      
      let stockBefore = 0;
      
      if (stockCheck.rows.length === 0) {
        // Create new stock record
        const newStock = await client.query(
          "INSERT INTO stock (item_id, quantity, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) RETURNING *",
          [item_id, quantity]
        );
        stockBefore = 0;
        console.log(`✅ New stock record created with quantity: ${quantity}`);
      } else {
        // Update existing stock - increase
        stockBefore = parseInt(stockCheck.rows[0].quantity);
        await client.query(
          "UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE item_id = $2",
          [quantity, item_id]
        );
        console.log(`✅ Stock increased: ${stockBefore} → ${stockBefore + quantity}`);
      }
      
      // Get updated stock
      const updatedStock = await client.query(
        "SELECT quantity FROM stock WHERE item_id = $1",
        [item_id]
      );
      
      const stockAfter = parseInt(updatedStock.rows[0].quantity);
      
      // Record movement
      await client.query(
        "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'PRODUCED', $3)",
        [item_id, 1, quantity]
      );
      
      console.log(`✅ Movement recorded: PRODUCED ${quantity} units`);
      
      await client.query('COMMIT');
      
      return res.status(200).json({
        success: true,
        message: "Stock produced successfully",
        item_id: item_id,
        stock_before: stockBefore,
        stock_after: stockAfter,
        quantity_produced: quantity,
        batch_number: batch_number || null,
        movement_recorded: true
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error producing stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error producing stock",
      error: error.message
    });
  }
});

// ✅ ADD STOCK API - Add stock from purchase/receipt
app.post("/api/stock/add", async (req, res) => {
  console.log("✅ Add Stock API called");
  
  try {
    const { item_id, quantity, reference } = req.body;
    
    console.log("📦 Adding stock:", { item_id, quantity, reference });
    
    // Validation
    if (!item_id || !quantity) {
      return res.status(400).json({
        success: false,
        message: "item_id and quantity are required"
      });
    }
    
    if (quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be greater than 0"
      });
    }
    
    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Check if stock exists
      const stockCheck = await client.query(
        "SELECT * FROM stock WHERE item_id = $1",
        [item_id]
      );
      
      let stockBefore = 0;
      
      if (stockCheck.rows.length === 0) {
        // Create new stock record
        const newStock = await client.query(
          "INSERT INTO stock (item_id, quantity, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) RETURNING *",
          [item_id, quantity]
        );
        stockBefore = 0;
        console.log(`✅ New stock record created with quantity: ${quantity}`);
      } else {
        // Update existing stock - increase
        stockBefore = parseInt(stockCheck.rows[0].quantity);
        await client.query(
          "UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE item_id = $2",
          [quantity, item_id]
        );
        console.log(`✅ Stock increased: ${stockBefore} → ${stockBefore + quantity}`);
      }
      
      // Get updated stock
      const updatedStock = await client.query(
        "SELECT quantity FROM stock WHERE item_id = $1",
        [item_id]
      );
      
      const stockAfter = parseInt(updatedStock.rows[0].quantity);
      
      // Record movement
      await client.query(
        "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'ADD', $3)",
        [item_id, 1, quantity]
      );
      
      console.log(`✅ Movement recorded: ADD ${quantity} units`);
      
      await client.query('COMMIT');
      
      return res.status(200).json({
        success: true,
        message: "Stock added successfully",
        item_id: item_id,
        stock_before: stockBefore,
        stock_after: stockAfter,
        quantity_added: quantity,
        reference: reference || null,
        movement_recorded: true
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error adding stock:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error adding stock",
      error: error.message
    });
  }
});

// ==================== PRODUCTION MANAGEMENT APIs ====================

// ✅ PRODUCTION SAVE API - Create production + Add items + Auto update stock
app.post("/api/production/save", async (req, res) => {
  console.log("✅ Production Save API called");
  
  try {
    const { production_date, user_id, product_id, quantity, raw_materials } = req.body;
    
    console.log("🏭 Creating production:", { production_date, user_id, product_id, quantity, raw_materials_count: raw_materials?.length });
    
    // Validation
    if (!production_date || !user_id || !product_id || !quantity || !raw_materials || raw_materials.length === 0) {
      return res.status(400).json({
        success: false,
        message: "production_date, user_id, product_id, quantity, and raw_materials are required"
      });
    }
    
    if (quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be greater than 0"
      });
    }
    
    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Step 1: Create production entry
      console.log("📝 Creating production entry...");
      const prodResult = await client.query(
        "INSERT INTO production (product_id, quantity, production_date, user_id, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'completed', NOW(), NOW()) RETURNING *",
        [product_id, quantity, production_date, user_id]
      );
      
      const productionId = prodResult.rows[0].id;
      console.log(`✅ Production entry created: id=${productionId}`);
      
      let consumedItems = [];
      let errors = [];
      
      // Step 2: Process raw materials (CONSUME)
      console.log("📉 Processing raw materials...");
      for (const rawMaterial of raw_materials) {
        try {
          const { item_id, quantity_used } = rawMaterial;
          
          if (!item_id || !quantity_used || quantity_used <= 0) {
            errors.push({
              item_id: item_id,
              error: "item_id and quantity_used are required and must be > 0"
            });
            continue;
          }
          
          // Check stock
          const stockCheck = await client.query(
            "SELECT * FROM stock WHERE item_id = $1",
            [item_id]
          );
          
          if (stockCheck.rows.length === 0) {
            errors.push({
              item_id: item_id,
              error: "Stock record not found"
            });
            continue;
          }
          
          const currentStock = parseInt(stockCheck.rows[0].quantity);
          
          if (currentStock < quantity_used) {
            errors.push({
              item_id: item_id,
              error: `Insufficient stock. Available: ${currentStock}, Required: ${quantity_used}`
            });
            continue;
          }
          
          // Insert into production_items
          await client.query(
            "INSERT INTO product_material (production_id, item_id, quantity, type, created_at) VALUES ($1, $2, $3, 'raw', NOW())",
            [productionId, item_id, quantity_used]
          );
          
          // Decrease stock
          await client.query(
            "UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE item_id = $2",
            [quantity_used, item_id]
          );
          
          // Record movement
          await client.query(
            "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'CONSUMED', $3)",
            [item_id, 1, quantity_used]
          );
          
          consumedItems.push({
            item_id: item_id,
            quantity_used: quantity_used,
            stock_before: currentStock,
            stock_after: currentStock - quantity_used
          });
          
          console.log(`✅ Raw material consumed: item_id=${item_id}, quantity=${quantity_used}`);
          
        } catch (error) {
          console.error(`❌ Error processing raw material:`, error.message);
          errors.push({
            item_id: rawMaterial.item_id,
            error: error.message
          });
        }
      }
      
      // Step 3: Process product (PRODUCE)
      console.log("📈 Processing product...");
      try {
        // Check if product stock exists
        const prodStockCheck = await client.query(
          "SELECT * FROM stock WHERE item_id = $1",
          [product_id]
        );
        
        let productStockBefore = 0;
        
        if (prodStockCheck.rows.length === 0) {
          // Create new stock record
          await client.query(
            "INSERT INTO stock (item_id, quantity, created_at, updated_at) VALUES ($1, $2, NOW(), NOW())",
            [product_id, quantity]
          );
          productStockBefore = 0;
        } else {
          // Update existing stock
          productStockBefore = parseInt(prodStockCheck.rows[0].quantity);
          await client.query(
            "UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE item_id = $2",
            [quantity, product_id]
          );
        }
        
        // Insert into production_items
        await client.query(
          "INSERT INTO product_material (production_id, item_id, quantity, type, created_at) VALUES ($1, $2, $3, 'product', NOW())",
          [productionId, product_id, quantity]
        );
        
        // Record movement
        await client.query(
          "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'PRODUCED', $3)",
          [product_id, 1, quantity]
        );
        
        console.log(`✅ Product produced: item_id=${product_id}, quantity=${quantity}`);
        
      } catch (error) {
        console.error(`❌ Error processing product:`, error.message);
        errors.push({
          item_id: product_id,
          error: error.message
        });
      }
      
      await client.query('COMMIT');
      
      console.log(`✅ Production completed successfully`);
      
      return res.status(200).json({
        success: true,
        message: "Production created and stock updated successfully",
        production_id: productionId,
        consumed_items: consumedItems,
        produced_quantity: quantity,
        errors: errors.length > 0 ? errors : null
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error saving production:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error saving production",
      error: error.message
    });
  }
});

// ✅ GET ITEMS BY TYPE API - Get RAW or PRODUCT items
app.get("/api/items/by-type/:type", async (req, res) => {
  console.log("✅ Get Items by Type API called");
  
  try {
    const { type } = req.params;
    
    if (!['RAW', 'PRODUCT'].includes(type.toUpperCase())) {
      return res.status(400).json({
        success: false,
        message: "Type must be RAW or PRODUCT"
      });
    }
    
    const result = await pool.query(
      "SELECT * FROM item_master WHERE item_type = $1 ORDER BY item_name ASC",
      [type.toUpperCase()]
    );
    
    console.log(`📋 Found ${result.rows.length} ${type} items`);
    
    return res.status(200).json({
      success: true,
      items: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error("❌ Error fetching items by type:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching items by type",
      error: error.message
    });
  }
});

// ✅ RETURN WITH PRODUCTION API - Return assigned items + Create production + Auto stock update
app.post("/api/return-with-production", async (req, res) => {
  console.log("✅ Return with Production API called");
  
  try {
    const { assembly_id, product_id, produced_quantity, assigned_items } = req.body;
    
    console.log("🔄 Processing return with production:", { assembly_id, product_id, produced_quantity, assigned_items_count: assigned_items?.length });
    
    // Validation
    if (!assembly_id || !product_id || !produced_quantity || !assigned_items || assigned_items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "assembly_id, product_id, produced_quantity, and assigned_items array are required"
      });
    }
    
    if (produced_quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: "produced_quantity must be greater than 0"
      });
    }
    
    // Start transaction
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      let consumedItems = [];
      let errors = [];
      
      // Step 1: Get assigned items from assembly (get all assigned items for this assembly)
      console.log("📋 Fetching assigned items for assembly:", assembly_id);
      const assemblyItemsResult = await client.query(
        `SELECT ai.* FROM assigned_items ai 
         WHERE ai.id IN (SELECT id FROM assigned_items WHERE status = 'assigned')
         LIMIT $1`,
        [assigned_items.length]
      );
      
      console.log(`✅ Found ${assemblyItemsResult.rows.length} assigned items`);
      
      // Step 2: Process each assigned item (CONSUME)
      console.log("📉 Processing raw materials (consuming)...");
      for (const assignedItem of assigned_items) {
        try {
          const itemId = assignedItem.item_id;
          const quantity = assignedItem.quantity || 1;
          
          // Check stock
          const stockCheck = await client.query(
            "SELECT * FROM stock WHERE item_id = $1",
            [itemId]
          );
          
          if (stockCheck.rows.length === 0) {
            errors.push({
              item_id: itemId,
              error: "Stock record not found"
            });
            continue;
          }
          
          const currentStock = parseInt(stockCheck.rows[0].quantity);
          
          if (currentStock < quantity) {
            errors.push({
              item_id: itemId,
              error: `Insufficient stock. Available: ${currentStock}, Required: ${quantity}`
            });
            continue;
          }
          
          // Decrease stock
          await client.query(
            "UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE item_id = $2",
            [quantity, itemId]
          );
          
          // Record movement
          await client.query(
            "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'CONSUMED', $3)",
            [itemId, 1, quantity]
          );
          
          consumedItems.push({
            item_id: itemId,
            quantity_used: quantity,
            stock_before: currentStock,
            stock_after: currentStock - quantity
          });
          
          console.log(`✅ Stock reduced for item ${itemId}: ${currentStock} → ${currentStock - quantity}`);
          
        } catch (error) {
          console.error(`❌ Error processing item:`, error.message);
          errors.push({
            item_id: assignedItem.item_id,
            error: error.message
          });
        }
      }
      
      // Step 3: Create production record
      console.log("📝 Creating production record...");
      const prodResult = await client.query(
        `INSERT INTO production (product_id, quantity, production_date, user_id, status, created_at, updated_at) 
         VALUES ($1, $2, NOW(), $3, 'completed', NOW(), NOW()) RETURNING *`,
        [product_id, produced_quantity, 1]
      );
      
      const productionId = prodResult.rows[0].id;
      console.log(`✅ Production record created: id=${productionId}`);
      
      // Step 4: Record production items (raw materials consumed)
      console.log("📦 Recording production items...");
      for (const item of consumedItems) {
        await client.query(
          `INSERT INTO product_material (production_id, item_id, quantity, type, created_at) 
           VALUES ($1, $2, $3, 'raw', NOW())`,
          [productionId, item.item_id, item.quantity_used]
        );
      }
      
      // Step 5: Increase product stock (PRODUCED)
      console.log("📈 Increasing product stock...");
      try {
        const prodStockCheck = await client.query(
          "SELECT * FROM stock WHERE item_id = $1",
          [product_id]
        );
        
        let productStockBefore = 0;
        
        if (prodStockCheck.rows.length === 0) {
          // Create new stock record
          await client.query(
            "INSERT INTO stock (item_id, quantity, created_at, updated_at) VALUES ($1, $2, NOW(), NOW())",
            [product_id, produced_quantity]
          );
          productStockBefore = 0;
        } else {
          // Update existing stock
          productStockBefore = parseInt(prodStockCheck.rows[0].quantity);
          await client.query(
            "UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE item_id = $2",
            [produced_quantity, product_id]
          );
        }
        
        // Record production item
        await client.query(
          `INSERT INTO product_material (production_id, item_id, quantity, type, created_at) 
           VALUES ($1, $2, $3, 'product', NOW())`,
          [productionId, product_id, produced_quantity]
        );
        
        // Record movement
        await client.query(
          "INSERT INTO stock_movements (item_id, location_id, movement_type, quantity) VALUES ($1, $2, 'PRODUCED', $3)",
          [product_id, 1, produced_quantity]
        );
        
        console.log(`✅ Product stock increased: ${productStockBefore} → ${productStockBefore + produced_quantity}`);
        
      } catch (error) {
        console.error(`❌ Error increasing product stock:`, error.message);
        errors.push({
          product_id: product_id,
          error: error.message
        });
      }
      
      // Step 6: Mark assigned items as returned
      console.log("✅ Marking assigned items as returned...");
      for (const item of assigned_items) {
        await client.query(
          "UPDATE assigned_items SET status = 'returned', returned_at = NOW(), updated_at = NOW() WHERE id = $1",
          [item.id]
        );
      }
      
      await client.query('COMMIT');
      
      console.log(`✅ Return with production completed successfully`);
      
      return res.status(200).json({
        success: true,
        message: "Items returned and production created successfully",
        production_id: productionId,
        assembly_id: assembly_id,
        consumed_items: consumedItems,
        produced_quantity: produced_quantity,
        items_returned: assigned_items.length,
        errors: errors.length > 0 ? errors : null
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error("❌ Error in return with production:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error in return with production",
      error: error.message
    });
  }
});

// ==================== USER DASHBOARD APIs ====================

// ✅ GET USER ASSIGNMENTS - User ke sab assignments with details
app.get("/api/user/:user_id/assignments", async (req, res) => {
  console.log("✅ Get User Assignments API called");
  
  try {
    const { user_id } = req.params;
    
    console.log("📋 Fetching assignments for user:", user_id);
    
    // Validate user exists
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [user_id]
    );
    
    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }
    
    // Get all assignments for user
    const result = await pool.query(`
      SELECT 
        ai.id,
        ai.item_id,
        im.item_name,
        im.category,
        ai.quantity,
        ai.status,
        ai.assigned_at,
        ai.returned_at,
        ai.location_id,
        ai.assembly_id,
        lm.location_name
      FROM assigned_items ai
      JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      WHERE ai.user_id = $1
      ORDER BY ai.assigned_at DESC
    `, [user_id]);
    
    console.log(`✅ Found ${result.rows.length} assignments`);
    
    // Format response with +/- signs
    const assignments = result.rows.map(row => ({
      id: row.id,
      item_id: row.item_id,
      item_name: row.item_name,
      category: row.category,
      quantity: row.quantity,
      quantity_display: row.status === 'assigned' ? `-${row.quantity}` : `+${row.quantity}`,
      status: row.status,
      assigned_at: row.assigned_at,
      returned_at: row.returned_at,
      location_id: row.location_id,
      location_name: row.location_name,
      assembly_id: row.assembly_id
    }));
    
    return res.status(200).json({
      success: true,
      user_id: parseInt(user_id),
      user_name: userCheck.rows[0].name,
      assignments: assignments,
      total_count: assignments.length,
      assigned_count: assignments.filter(a => a.status === 'assigned').length,
      returned_count: assignments.filter(a => a.status === 'returned').length
    });
    
  } catch (error) {
    console.error("❌ Error fetching user assignments:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching user assignments",
      error: error.message
    });
  }
});

// ✅ GET USER RETURNS - User ke sab returns with details
app.get("/api/user/:user_id/returns", async (req, res) => {
  console.log("✅ Get User Returns API called");
  
  try {
    const { user_id } = req.params;
    
    console.log("📋 Fetching returns for user:", user_id);
    
    // Validate user exists
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [user_id]
    );
    
    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }
    
    // Get all returned items for user
    const result = await pool.query(`
      SELECT 
        ai.id,
        ai.item_id,
        im.item_name,
        im.category,
        ai.quantity,
        ai.status,
        ai.assigned_at,
        ai.returned_at,
        ai.location_id,
        lm.location_name
      FROM assigned_items ai
      JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      WHERE ai.user_id = $1 AND ai.status = 'returned'
      ORDER BY ai.returned_at DESC
    `, [user_id]);
    
    console.log(`✅ Found ${result.rows.length} returns`);
    
    // Format response
    const returns = result.rows.map(row => ({
      id: row.id,
      item_id: row.item_id,
      item_name: row.item_name,
      category: row.category,
      quantity: row.quantity,
      quantity_display: `+${row.quantity}`,
      status: row.status,
      assigned_at: row.assigned_at,
      returned_at: row.returned_at,
      location_id: row.location_id,
      location_name: row.location_name
    }));
    
    return res.status(200).json({
      success: true,
      user_id: parseInt(user_id),
      user_name: userCheck.rows[0].name,
      returns: returns,
      total_returned: returns.length
    });
    
  } catch (error) {
    console.error("❌ Error fetching user returns:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching user returns",
      error: error.message
    });
  }
});

// ✅ GET USER PRODUCTIONS - User ke sab productions with details
app.get("/api/user/:user_id/productions", async (req, res) => {
  console.log("✅ Get User Productions API called");
  
  try {
    const { user_id } = req.params;
    
    console.log("📋 Fetching productions for user:", user_id);
    
    // Validate user exists
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [user_id]
    );
    
    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }
    
    // Get all productions for user
    const productionsResult = await pool.query(`
      SELECT 
        p.id,
        p.product_id,
        im.item_name as product_name,
        p.quantity as produced_quantity,
        p.production_date,
        p.status,
        p.created_at
      FROM production p
      JOIN item_master im ON p.product_id = im.id
      WHERE p.user_id = $1
      ORDER BY p.production_date DESC
    `, [user_id]);
    
    console.log(`✅ Found ${productionsResult.rows.length} productions`);
    
    // Get details for each production
    const productions = await Promise.all(
      productionsResult.rows.map(async (prod) => {
        // Get raw materials consumed
        const rawMaterialsResult = await pool.query(`
          SELECT 
            pm.item_id,
            im.item_name,
            pm.quantity
          FROM product_material pm
          JOIN item_master im ON pm.item_id = im.id
          WHERE pm.production_id = $1 AND pm.type = 'raw'
        `, [prod.id]);
        
        return {
          id: prod.id,
          product_id: prod.product_id,
          product_name: prod.product_name,
          produced_quantity: prod.produced_quantity,
          produced_quantity_display: `+${prod.produced_quantity}`,
          production_date: prod.production_date,
          status: prod.status,
          created_at: prod.created_at,
          raw_materials_consumed: rawMaterialsResult.rows.map(rm => ({
            item_id: rm.item_id,
            item_name: rm.item_name,
            quantity: rm.quantity,
            quantity_display: `-${rm.quantity}`
          })),
          total_consumed: rawMaterialsResult.rows.reduce((sum, rm) => sum + rm.quantity, 0)
        };
      })
    );
    
    return res.status(200).json({
      success: true,
      user_id: parseInt(user_id),
      user_name: userCheck.rows[0].name,
      productions: productions,
      total_productions: productions.length
    });
    
  } catch (error) {
    console.error("❌ Error fetching user productions:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching user productions",
      error: error.message
    });
  }
});

// ==================== USER MANAGEMENT APIs ====================

// GET USERS - Get all users
app.get("/api/users", async (req, res) => {
  console.log("✅ Get Users API called");
  
  try {
    const result = await pool.query(`
      SELECT 
        u.id,
        u.name,
        u.email,
        u.role,
        u.status,
        u.location_id,
        lm.location_name,
        u.created_at,
        u.updated_at
      FROM registeredusers u
      LEFT JOIN location_master lm ON u.location_id = lm.id
      ORDER BY u.created_at DESC
    `);
    
    console.log(`👥 Found ${result.rows.length} users`);
    console.log("Sample user:", result.rows[0]); // Debug log
    
    return res.status(200).json({
      success: true,
      users: result.rows,
      count: result.rows.length,
    });
  } catch (error) {
    console.error("❌ Error fetching users:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching users",
      error: error.message,
    });
  }
});

// CREATE USER - Add new user
app.post("/api/users", async (req, res) => {
  console.log("✅ Create User API called");
  
  try {
    const { name, email, password, role = "USER" } = req.body;
    
    console.log("👤 Creating user:", { name, email, role });

    // Validation
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, and password are required",
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // Check if user already exists
    const existingUser = await pool.query(
      "SELECT * FROM registeredusers WHERE LOWER(email) = LOWER($1)",
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "User with this email already exists",
      });
    }

    // Insert new user
    const result = await pool.query(
      `INSERT INTO registeredusers (name, email, password, role, status, created_at, updated_at) 
       VALUES ($1, $2, $3, $4, 'ACTIVE', NOW(), NOW()) RETURNING id, name, email, role, status, created_at`,
      [name, email, password, role]
    );

    console.log("✅ User created:", result.rows[0]);

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      user: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error creating user:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error creating user",
      error: error.message,
    });
  }
});

// UPDATE USER - Update user details
app.put("/api/users/:id", async (req, res) => {
  console.log("✅ Update User API called");
  
  try {
    const { id } = req.params;
    const { name, email, role } = req.body;
    
    console.log("👤 Updating user:", { id, name, email, role });

    // Validation
    if (!name || !email) {
      return res.status(400).json({
        success: false,
        message: "Name and email are required",
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // Check if user exists
    const userExists = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [id]
    );

    if (userExists.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Check if email is already taken by another user
    const emailExists = await pool.query(
      "SELECT * FROM registeredusers WHERE LOWER(email) = LOWER($1) AND id != $2",
      [email, id]
    );

    if (emailExists.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Email is already taken by another user",
      });
    }

    // Update user
    const result = await pool.query(
      `UPDATE registeredusers 
       SET name = $1, email = $2, role = $3, updated_at = NOW() 
       WHERE id = $4 
       RETURNING id, name, email, role, status, created_at, updated_at`,
      [name, email, role || 'USER', id]
    );

    console.log("✅ User updated:", result.rows[0]);

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      user: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error updating user:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error updating user",
      error: error.message,
    });
  }
});

// DELETE USER - Delete user (Web-friendly alternative using POST)
app.post("/api/users/delete/:id", async (req, res) => {
  console.log("✅ Delete User (POST method) API called");
  console.log("🔍 Request details:");
  console.log("  - Method:", req.method);
  console.log("  - URL:", req.url);
  console.log("  - Headers:", JSON.stringify(req.headers, null, 2));
  console.log("  - Origin:", req.headers.origin);
  console.log("  - User-Agent:", req.headers['user-agent']);
  
  try {
    const { id } = req.params;
    
    console.log("�️ Deleting user with ID:", id, "Type:", typeof id);

    // Validate ID
    if (!id || isNaN(parseInt(id))) {
      console.log("❌ Invalid user ID provided");
      return res.status(400).json({
        success: false,
        message: "Invalid user ID provided"
      });
    }

    // Check if user exists first
    console.log("🔍 Checking if user exists...");
    const userExists = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [parseInt(id)]
    );

    console.log("🔍 User exists query result:", userExists.rows.length);

    if (userExists.rows.length === 0) {
      console.log(`❌ User not found with ID: ${id}`);
      return res.status(404).json({
        success: false,
        message: `User not found with ID: ${id}`
      });
    }

    const user = userExists.rows[0];
    console.log("✅ User found:", user.name, `(${user.email})`);

    // Prevent deleting admin user
    if (user.email === "incitegravity@gmail.com") {
      console.log("⚠️ Attempting to delete admin user - blocked");
      return res.status(403).json({
        success: false,
        message: "Cannot delete main admin user",
      });
    }

    // Delete user
    console.log("🔄 Attempting to delete user...");
    const result = await pool.query(
      "DELETE FROM registeredusers WHERE id = $1 RETURNING *",
      [parseInt(id)]
    );

    console.log("✅ Delete query executed, affected rows:", result.rowCount);
    console.log("✅ User deleted:", result.rows[0].name);

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
      deleted_user: {
        id: result.rows[0].id,
        name: result.rows[0].name,
        email: result.rows[0].email
      },
    });
  } catch (error) {
    console.error("❌ Error deleting user:", error.message);
    console.error("❌ Full error stack:", error.stack);
    return res.status(500).json({
      success: false,
      message: "Error deleting user",
      error: error.message,
    });
  }
});

// DEBUG ENDPOINTS - For testing web requests
app.get("/api/debug/users", async (req, res) => {
  console.log("🐛 Debug: Get all users for testing");
  try {
    const result = await pool.query("SELECT id, name, email FROM registeredusers ORDER BY id");
    return res.json({
      success: true,
      users: result.rows,
      message: "Debug endpoint working"
    });
  } catch (error) {
    return res.json({
      success: false,
      error: error.message
    });
  }
});

app.get("/api/debug/user/:id", async (req, res) => {
  console.log("🐛 Debug: Check specific user");
  const { id } = req.params;
  try {
    const result = await pool.query("SELECT * FROM registeredusers WHERE id = $1", [id]);
    return res.json({
      success: true,
      user: result.rows[0] || null,
      exists: result.rows.length > 0,
      message: `User ${id} check complete`
    });
  } catch (error) {
    return res.json({
      success: false,
      error: error.message
    });
  }
});

// TEST DELETE API - Simple test endpoint
app.delete("/api/test-delete/:id", async (req, res) => {
  console.log("🧪 Test Delete API called");
  const { id } = req.params;
  console.log("Test ID received:", id, "Type:", typeof id);
  
  return res.json({
    success: true,
    message: "Test delete endpoint working",
    received_id: id,
    parsed_id: parseInt(id)
  });
});

// DELETE USER - Delete user (Enhanced with debugging)
app.delete("/api/users/:id", async (req, res) => {
  console.log("✅ DELETE User API called");
  console.log("🔍 Request details:");
  console.log("  - Method:", req.method);
  console.log("  - URL:", req.url);
  console.log("  - Headers:", JSON.stringify(req.headers, null, 2));
  console.log("  - Origin:", req.headers.origin);
  console.log("  - User-Agent:", req.headers['user-agent']);
  
  try {
    const { id } = req.params;
    console.log("🗑️ Deleting user id:", id);
    console.log("📊 ID type:", typeof id);
    console.log("📊 Parsed ID:", parseInt(id));
    
    // Validate ID
    if (!id || isNaN(parseInt(id))) {
      console.log("❌ Invalid user ID provided");
      return res.status(400).json({
        success: false,
        message: "Invalid user ID provided"
      });
    }
    
    // Check if user exists
    console.log("🔍 Checking if user exists...");
    const checkUser = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [parseInt(id)]
    );
    
    console.log("📊 User check result:", checkUser.rows.length);
    
    if (checkUser.rows.length === 0) {
      console.log(`❌ User not found with ID: ${id}`);
      return res.status(404).json({
        success: false,
        message: `User not found with ID: ${id}`
      });
    }
    
    const user = checkUser.rows[0];
    console.log("✅ User found:", user.name, `(${user.email})`);
    
    // Prevent deleting admin user
    if (user.email === "incitegravity@gmail.com") {
      console.log("⚠️ Attempting to delete admin user - blocked");
      return res.status(403).json({
        success: false,
        message: "Cannot delete main admin user"
      });
    }
    
    // Delete user
    console.log("🔄 Executing delete query...");
    const result = await pool.query(
      "DELETE FROM registeredusers WHERE id = $1 RETURNING *",
      [parseInt(id)]
    );
    
    console.log("✅ Delete query executed successfully");
    console.log("📊 Affected rows:", result.rowCount);
    console.log("✅ Deleted user:", result.rows[0].name);
    
    res.json({
      success: true,
      message: "User deleted successfully",
      user: {
        id: result.rows[0].id,
        name: result.rows[0].name,
        email: result.rows[0].email
      }
    });
    
  } catch (error) {
    console.error("❌ Delete user error:", error.message);
    console.error("❌ Full error stack:", error.stack);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: error.message
    });
  }
});

// TOGGLE USER STATUS - Activate/Deactivate user
app.put("/api/users/:id/status", async (req, res) => {
  console.log("✅ Toggle User Status API called");
  
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    console.log("🔄 Toggling user status:", { id, status });

    // Validation
    if (!status || !['ACTIVE', 'INACTIVE'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be either 'ACTIVE' or 'INACTIVE'",
      });
    }

    // Check if user exists
    const userExists = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [id]
    );

    if (userExists.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Update user status
    const result = await pool.query(
      `UPDATE registeredusers 
       SET status = $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING id, name, email, role, status, updated_at`,
      [status, id]
    );

    console.log("✅ User status updated:", result.rows[0]);

    return res.status(200).json({
      success: true,
      message: `User ${status.toLowerCase()} successfully`,
      user: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error updating user status:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error updating user status",
      error: error.message,
    });
  }
});

// CHANGE USER ROLE - Update user role
app.put("/api/users/:id/role", async (req, res) => {
  console.log("✅ Change User Role API called");
  
  try {
    const { id } = req.params;
    const { role } = req.body;
    
    console.log("👑 Changing user role:", { id, role });

    // Validation
    if (!role || !['USER', 'ADMIN'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be either 'USER' or 'ADMIN'",
      });
    }

    // Check if user exists
    const userExists = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [id]
    );

    if (userExists.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Update user role
    const result = await pool.query(
      `UPDATE registeredusers 
       SET role = $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING id, name, email, role, status, updated_at`,
      [role, id]
    );

    console.log("✅ User role updated:", result.rows[0]);

    return res.status(200).json({
      success: true,
      message: `User role changed to ${role} successfully`,
      user: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error changing user role:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error changing user role",
      error: error.message,
    });
  }
});

// ASSIGN LOCATION TO USER - Admin can assign location to user
app.put("/api/users/:id/location", async (req, res) => {
  console.log("✅ Assign Location to User API called");
  
  try {
    const { id } = req.params;
    const { location_id, admin_id } = req.body;
    
    console.log("📍 Assigning location to user:", { user_id: id, location_id, admin_id });

    // Validation
    if (!location_id) {
      return res.status(400).json({
        success: false,
        message: "Location ID is required",
      });
    }

    // Admin verification is completely optional - skip if not provided
    console.log("⚠️ Admin verification skipped - admin_id is optional");

    // Check if user exists
    const userExists = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [parseInt(id)]
    );

    if (userExists.rows.length === 0) {
      console.log("❌ User not found with ID:", id);
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Check if location exists
    const locationExists = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [parseInt(location_id)]
    );

    if (locationExists.rows.length === 0) {
      console.log("❌ Location not found with ID:", location_id);
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }

    console.log("✅ Location found:", locationExists.rows[0].location_name);

    // Update user location
    const result = await pool.query(
      `UPDATE registeredusers 
       SET location_id = $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING id, name, email, role, status, location_id, updated_at`,
      [parseInt(location_id), parseInt(id)]
    );

    console.log("✅ User location assigned:", result.rows[0]);

    return res.status(200).json({
      success: true,
      message: `Location assigned to user successfully`,
      user: result.rows[0],
      location: locationExists.rows[0],
    });
  } catch (error) {
    console.error("❌ Error assigning location to user:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error assigning location to user",
      error: error.message,
    });
  }
});

// GET USER BY ID - Get single user details
app.get("/api/users/:id", async (req, res) => {
  console.log("✅ Get User by ID API called");
  
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      `SELECT id, name, email, role, status, created_at, location_id, updated_at 
       FROM registeredusers WHERE id = $1`,
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }
    
    console.log("👤 User found:", result.rows[0]);
    
    return res.status(200).json({
      success: true,
      user: result.rows[0],
    });
  } catch (error) {
    console.error("❌ Error fetching user:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching user",
      error: error.message,
    });
  }
});

// BULK DELETE USERS - Delete multiple users
app.post("/api/users/bulk-delete", async (req, res) => {
  console.log("✅ Bulk Delete Users API called");
  
  try {
    const { user_ids } = req.body;
    
    if (!user_ids || !Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "user_ids array is required",
      });
    }

    // Check for admin user protection
    const adminCheck = await pool.query(
      "SELECT id FROM registeredusers WHERE id = ANY($1) AND email = 'incitegravity@gmail.com'",
      [user_ids]
    );

    if (adminCheck.rows.length > 0) {
      return res.status(403).json({
        success: false,
        message: "Cannot delete main admin user",
      });
    }

    // Delete users
    const result = await pool.query(
      "DELETE FROM registeredusers WHERE id = ANY($1) RETURNING id, name, email",
      [user_ids]
    );

    console.log(`✅ Bulk deleted ${result.rows.length} users`);

    return res.status(200).json({
      success: true,
      message: `Successfully deleted ${result.rows.length} users`,
      deleted_count: result.rows.length,
      deleted_users: result.rows,
    });
  } catch (error) {
    console.error("❌ Error bulk deleting users:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error deleting users",
      error: error.message,
    });
  }
});



// app.get("/api/get-assignments", async (req, res) => {
//   console.log("Get Assignments API called");
//   try {
//     // const { user_id, include_all } = req.query;
//     let { user_id, include_all } = req.query;
//     console.log( user_id, include_all);
    

// // Default include_all = false
// include_all = include_all !== 'undefined';
//     console.log("Get Assignments for User:", user_id, "Include All:", include_all);

//     // Use assigned_items table (correct table)
//     let query = `
//       SELECT 
//         ai.id,
//         ai.item_id,
//         ai.location_id,
//         ai.user_id,
//         ai.quantity,
//         ai.assigned_at,
//         ai.returned_at,
//         ai.status,
//         im.item_name,
//         im.category,
//         lm.location_name
//       FROM assigned_items ai
//       JOIN item_master im ON ai.item_id = im.id
//       JOIN location_master lm ON ai.location_id = lm.id
//     `;
    
//     let queryParams = [];
//     let whereConditions = [];
//     let paramIndex = 1;

//     // Add user filter if provided
//     if (user_id && user_id !== 'undefined' && user_id !== '') {
//       whereConditions.push(`ai.user_id = $${paramIndex}`);
//       queryParams.push(parseInt(user_id));
//       paramIndex++;
//     }

//     // Filter only assigned items (not returned) unless include_all is true
//  // Only filter when include_all is NOT true
// if (!include_all) {
//   whereConditions.push(`LOWER(ai.status) IN ('issued','partial')`);
// }
//     // Add WHERE clause if we have conditions
//     if (whereConditions.length > 0) {
//       query += ` WHERE ${whereConditions.join(' AND ')}`;
//     }

//     query += ` ORDER BY ai.assigned_at DESC`;

//     console.log("Query:", query);
//     console.log("Params:", queryParams);

//     const result = await pool.query(query, queryParams);
    
//     console.log(`Found ${result.rows.length} assignments`);
//     console.log("Sample assignment:", result.rows[0]);
//     console.log( result.rows)

//     return res.status(200).json({
//       success: true,
//       assignments: result.rows,
//       total: result.rows.length
//     });

//   } catch (error) {
//     console.error("Error fetching assignments:", error.message);
//     return res.status(500).json({
//       success: false,
//       message: "Error fetching assignments",
//       error: error.message,
//     });
//   }
// });

// GET HISTORY API - Updated for assigned_items table
app.get("/api/get-assignments", async (req, res) => {
  console.log("Get Assignments API called");
  try {
    let { user_id, include_all } = req.query;
    console.log(user_id, include_all);
    
    include_all = include_all !== 'undefined';
    console.log("Get Assignments for User:", user_id, "Include All:", include_all);

    // Use assigned_items table (correct table)
    let query = `SELECT 
      ai.id,
      ai.item_id,
      ai.location_id,
      ai.user_id,
        ai.assembly_id,
      ai.quantity,
      ai.assigned_at,
      ai.returned_at,
      ai.status,
      im.item_name,
      im.category,
      lm.location_name,
      ru.name as user_name
    FROM assigned_items ai
    JOIN item_master im ON ai.item_id = im.id
    JOIN location_master lm ON ai.location_id = lm.id
    JOIN registeredusers ru ON ai.user_id = ru.id`;  // ✅ YE LINE ADD KARO

    let queryParams = [];
    let whereConditions = [];
    let paramIndex = 1;

    // Add user filter if provided
    if (user_id && user_id !== 'undefined' && user_id !== '') {
      whereConditions.push(`ai.user_id = $${paramIndex}`);
      queryParams.push(parseInt(user_id));
      paramIndex++;
    }

    // Filter only assigned items (not returned) unless include_all is true
    if (!include_all) {
      whereConditions.push(`LOWER(ai.status) IN ('issued','partial')`);
    }

    // Add WHERE clause if we have conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += ` ORDER BY ai.assigned_at DESC`;

    console.log("Query:", query);
    console.log("Params:", queryParams);

    const result = await pool.query(query, queryParams);
    console.log(`Found ${result.rows.length} assignments`);
    console.log("Sample assignment:", result.rows[0]);
    console.log(result.rows);

    return res.status(200).json({
      success: true,
      assignments: result.rows,
      total: result.rows.length,
    });
  } catch (error) {
    console.error("Error fetching assignments:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching assignments",
      error: error.message,
    });
  }
});

app.get("/api/get-history", async (req, res) => {
  console.log("✅ Get History API called");
  try {
    const { user_id } = req.query;
    console.log("📦 Get History for User:", user_id);

    let query = `
      SELECT 
        ai.id,
        ai.item_id,
        ai.location_id,
        ai.user_id,
        ai.assigned_at,
        ai.returned_at,
        ai.status,
        ai.quantity,
        im.item_name,
        im.category,
        lm.location_name,
        ru.name as user_name,
        ru.email as user_email
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      LEFT JOIN registeredusers ru ON ai.user_id = ru.id
    `;
    
    let queryParams = [];
    let whereConditions = [];
    let paramIndex = 1;

    // Add user filter if provided
    if (user_id && user_id !== 'undefined' && user_id !== '') {
      whereConditions.push(`ai.user_id = $${paramIndex}`);
      queryParams.push(parseInt(user_id)); // Convert to integer to match column type
      paramIndex++;
    }

    // Add WHERE clause if we have conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += ` ORDER BY ai.assigned_at DESC`;

    console.log("🔍 History Query:", query);
    console.log("📋 History Params:", queryParams);

    const result = await pool.query(query, queryParams);
    
    console.log(`📋 Found ${result.rows.length} history records`);
    console.log("📋 Sample history:", result.rows[0]);

    return res.status(200).json({
      success: true,
      assignments: result.rows,
      total: result.rows.length
    });

  } catch (error) {
    console.error("❌ Error fetching history:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching history",
      error: error.message,
    });
  }
});


// ASSIGN ITEM API
app.post("/api/assign-item", async (req, res) => {
  console.log("✅ Assign Item API called");
  
  try {
    const { item_ids, location_id, user_id } = req.body;
    
    console.log("📦 Assign Items:", { item_ids, location_id, user_id });

    // Validate required fields
  if (!item_ids || item_ids.length === 0) {
  return res.status(400).json({
    success: false,
    message: "Items required"
  });
}
    // Convert user_id to integer if it's a string
    let userId = user_id;
    if (typeof user_id === 'string') {
      const match = user_id.match(/\d+/);
      userId = match ? parseInt(match[0]) : 1;
    }

    // Check if user exists
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [userId]
    );

    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Check if location exists
    const locationCheck = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [location_id]
    );

    if (locationCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }

    // Start transaction
    await pool.query('BEGIN');

    try {
      // Step 1 → Create assembly record
      const assembly = await pool.query(`
        INSERT INTO assembly_records(user_id, location_id)
        VALUES($1, $2) RETURNING id
      `, [userId, location_id]);

      const assemblyId = assembly.rows[0].id;
      console.log("✅ Assembly record created:", assemblyId);

      // Step 2 → Insert items and create movements
      // for (const itemId of item_ids) {
      //   // Check if item exists
      //   const itemCheck = await pool.query(
      //     "SELECT * FROM item_master WHERE id = $1",
      //     [itemId]
      //   );

      //   if (itemCheck.rows.length === 0) {
      //     throw new Error(`Item with ID ${itemId} not found`);
      //   }

      //   // Insert into assembly_items
      //   await pool.query(`
      //     INSERT INTO assembly_items(assembly_id, item_id)
      //     VALUES($1, $2)
      //   `, [assemblyId, itemId]);

      //   // Step 3 → Inventory movement
      //   await pool.query(`
      //     INSERT INTO inventory_movements(item_id, location_id, user_id, action_type)
      //     VALUES($1, $2, $3, $4)
      //   `, [itemId, location_id, userId, "ASSIGNED"]);
      // }
for (const itemId of item_ids) {

  const itemCheck = await pool.query(
    "SELECT * FROM item_master WHERE id = $1",
    [itemId]
  );

  if (itemCheck.rows.length === 0) {
    throw new Error(`Item with ID ${itemId} not found`);
  }

  // assembly item
  await pool.query(`
    INSERT INTO assembly_items(assembly_id, item_id)
    VALUES($1, $2)
  `, [assemblyId, itemId]);

  // assigned_items table
  await pool.query(`
    INSERT INTO assigned_items
    (item_id, location_id, user_id, quantity, status, assigned_at)
    VALUES ($1, $2, $3, 1, 'assigned', NOW())
  `, [itemId, location_id, userId]);

  // stock decrease
  await pool.query(`
    UPDATE stock
    SET quantity = quantity - 1, updated_at = NOW()
    WHERE item_id = $1 AND location_id = $2
  `, [itemId, location_id]);

  // stock movement
  await pool.query(`
    INSERT INTO stock_movements (item_id, location_id, movement_type, quantity)
    VALUES ($1, $2, 'ASSIGNED', 1)
  `, [itemId, location_id]);

  // inventory movement
  await pool.query(`
    INSERT INTO inventory_movements(item_id, location_id, user_id, action_type)
    VALUES($1, $2, $3, $4)
  `, [itemId, location_id, userId, "ASSIGNED"]);
}
      await pool.query('COMMIT');

      console.log(`✅ Successfully assigned ${item_ids.length} items to assembly ${assemblyId}`);

      return res.status(200).json({
        success: true,
        message: `Successfully assigned ${item_ids.length} items`,
        assembly_id: assemblyId,
        assigned_items: item_ids.length
      });

    } catch (error) {
      await pool.query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error("❌ Error assigning items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error assigning items",
      error: error.message,
    });
  }
});

// RETURN ITEM API - Updated for assigned_items table with stock management
app.post("/api/return-item", async (req, res) => {
  console.log("✅ Return Item API called");
  
  try {
    const { id } = req.body;
    
    console.log("🔄 Return Item ID:", id);

    // Validate required fields
    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Assignment ID is required",
      });
    }

    // Check if assigned item exists
    const checkResult = await pool.query(
      "SELECT * FROM assigned_items WHERE id = $1",
      [id]
    );

    if (checkResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Assigned item not found",
      });
    }

    const assignedItem = checkResult.rows[0];

    // Check if already returned
    if (assignedItem.status === 'returned') {
      return res.status(400).json({
        success: false,
        message: "Item is already returned",
      });
    }

    // Start transaction
    console.log("🔄 Starting transaction for item return...");
    await pool.query('BEGIN');

    try {
      // Step 1: Update assignment status to 'returned'
      console.log(`📝 Updating assignment status to returned...`);
      const updateResult = await pool.query(`
        UPDATE assigned_items 
        SET status = 'returned', returned_at = NOW()
        WHERE id = $1
        RETURNING *
      `, [id]);

      console.log("✅ Assignment status updated:", updateResult.rows[0]);

      // Step 2: INCREASE stock by returned quantity
      const itemId = assignedItem.item_id;
      const locationId = assignedItem.location_id;
      const returnedQuantity = assignedItem.quantity;

      console.log(`📈 Increasing stock for item ${itemId} by ${returnedQuantity}...`);
      const stockUpdate = await pool.query(`
        UPDATE stock 
        SET quantity = quantity + $1, updated_at = NOW()
        WHERE item_id = $2 AND location_id = $3
        RETURNING *
      `, [returnedQuantity, itemId, locationId]);

      if (stockUpdate.rows.length > 0) {
        console.log(`✅ Stock increased:`, stockUpdate.rows[0]);
      } else {
        console.log(`⚠️ No stock record found for item ${itemId} at location ${locationId}`);
      }

      // Step 3: Record stock movement
      console.log(`📝 Recording stock movement for item return...`);
      await pool.query(`
        INSERT INTO stock_movements (item_id, location_id, movement_type, quantity)
        VALUES ($1, $2, 'RETURNED', $3)
      `, [itemId, locationId, returnedQuantity]);

      console.log(`✅ Stock movement recorded`);

      // Commit transaction
      console.log("🔄 Committing transaction...");
      await pool.query('COMMIT');

      return res.status(200).json({
        success: true,
        message: "Item returned successfully",
        returned_item: updateResult.rows[0],
        stock_updated: stockUpdate.rows.length > 0,
        stock_info: stockUpdate.rows[0] || null
      });

    } catch (error) {
      console.log("🔄 Rolling back transaction...");
      await pool.query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error("❌ Error returning item:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error returning item",
      error: error.message,
    });
  }
});
// console.log("User ID:", user_id);
// console.log("Location ID:", location_id);
// GET CART API - Get assigned items for assembly
app.get("/api/get-cart/:assembly_id", async (req, res) => {
  console.log("✅ Get Cart API called");
  
  try {
    const { assembly_id } = req.params;
    
    console.log("📦 Get Cart for Assembly ID:", assembly_id);

    // Validate assembly_id
    if (!assembly_id) {
      return res.status(400).json({
        success: false,
        message: "Assembly ID is required",
      });
    }

    // Check if assembly exists
    const assemblyCheck = await pool.query(
      "SELECT * FROM assembly_records WHERE id = $1",
      [assembly_id]
    );

    if (assemblyCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Assembly not found",
      });
    }

    // Get all items for this assembly
    const result = await pool.query(`
      SELECT 
        ai.*,
        im.item_name,
        im.category,
        lm.location_name
      FROM assembly_items ai
      JOIN item_master im ON ai.item_id = im.id  
      JOIN assembly_records ar ON ai.assembly_id = ar.id
      JOIN location_master lm ON ar.location_id = lm.id
      WHERE ai.assembly_id = $1
      ORDER BY ai.id ASC
    `, [assembly_id]);

    console.log(`📋 Found ${result.rows.length} items in cart`);

    return res.status(200).json({
      success: true,
      items: result.rows,
      assembly_id: assembly_id,
      total_items: result.rows.length
    });

  } catch (error) {
    console.error("❌ Error fetching cart:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching cart",
      error: error.message,
    });
  }
});

// RETURN ALL ITEMS API - Return all assigned items for an assembly
app.post("/api/return-all-items", async (req, res) => {
  console.log("✅ Return All Items API called");
  
  const client = await pool.connect();
  
  try {
    const { user_id,location_id } = req.body;
    
    console.log("📦 Return All Items for User ID:", user_id, "Location ID:", location_id);

    // Validate required fields
    if (!user_id) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    // Check if user exists
    const userCheck = await client.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [user_id]
    );

    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Start transaction
    await client.query("BEGIN");

    // Get all assigned items for user (with optional location filter)
    let query = `
      SELECT ai.id, ai.item_id, ai.quantity, ai.location_id
      FROM assigned_items ai
      WHERE ai.user_id = $1 
      AND ai.status = 'assigned'
    `;
    const params = [user_id];

    if (location_id) {
      query += ` AND ai.location_id = $2`;
      params.push(location_id);
    }

    const assignedItems = await client.query(query, params);

    if (assignedItems.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "No issued items found for this user",
      });
    }

    console.log(`📦 Found ${assignedItems.rows.length} items to return`);

    // Update all items to 'returned' status
    // const updateResult = await client.query(`
    //   UPDATE assigned_items 
    //   SET status = 'returned', returned_at = NOW()
    //   WHERE user_id = $1 AND status = 'issued'
    //   RETURNING *
    // `, [user_id]);
let updateQuery = `
  UPDATE assigned_items
  SET status = 'returned', returned_at = NOW()
  WHERE user_id = $1 AND status = 'assigned'
`;
const updateParams = [user_id];

if (location_id) {
  updateQuery += ` AND location_id = $2`;
  updateParams.push(location_id);
}

updateQuery += ` RETURNING *`;

const updateResult = await client.query(updateQuery, updateParams);
    // Process stock increases and create audit trail
    let stockUpdatedCount = 0;

    for (const item of assignedItems.rows) {
      const itemId = item.item_id;
      const itemLocationId = item.location_id;
      const quantity = item.quantity || 1;

      // Increase stock
      const stockUpdate = await client.query(`
        UPDATE stock 
        SET quantity = quantity + $1, updated_at = NOW()
        WHERE item_id = $2 AND location_id = $3
        RETURNING *
      `, [quantity, itemId, itemLocationId]);

      if (stockUpdate.rows.length > 0) {
        stockUpdatedCount++;

        // Create stock_movements record for audit trail
        await client.query(`
          INSERT INTO stock_movements (item_id, location_id, movement_type, quantity)
          VALUES ($1, $2, 'RECEIVED', $3)
        `, [itemId, itemLocationId, quantity]);

        console.log(`✅ Stock increased for item ${itemId}: +${quantity}`);
      }
    }

    // Commit transaction
    await client.query("COMMIT");

    console.log(`✅ ${updateResult.rows.length} items returned successfully, ${stockUpdatedCount} stock records updated`);

    return res.status(200).json({
      success: true,
      message: `${updateResult.rows.length} items returned successfully and stock increased`,
      returned_count: updateResult.rows.length,
      stock_updated: stockUpdatedCount > 0,
      stock_updated_count: stockUpdatedCount
    });

  } catch (error) {
    await client.query("ROLLBACK");
    console.error("❌ Error returning all items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error returning all items",
      error: error.message,
    });
  } finally {
    client.release();
  }
});

// ASSIGN ITEMS API - Updated for assigned_items table
app.post("/api/assign-items", async (req, res) => {
  console.log("✅ Assign Items API called");
  
  try {
    const { item_ids, location_id, user_id, quantity = 1 } = req.body;
    
    console.log("📦 Assign Items:", { item_ids, location_id, user_id, quantity });

    // Validate required fields
    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0 || !location_id || !user_id) {
      console.log("❌ Validation failed: Missing required fields");
      return res.status(400).json({
        success: false,
        message: "Item IDs array, location ID, and user ID are required",
      });
    }

    // Convert user_id to integer if it's a string
    let userId = user_id;
    if (typeof user_id === 'string') {
      const match = user_id.match(/\d+/);
      userId = match ? parseInt(match[0]) : 1;
    }
    
    console.log("👤 User ID after conversion:", userId, "Type:", typeof userId);

    // Check if user exists
    console.log("🔍 Checking if user exists...");
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [userId]
    );

    if (userCheck.rows.length === 0) {
      console.log("❌ User not found with ID:", userId);
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }
    
    console.log("✅ User found:", userCheck.rows[0].name);

    // ✅ Validate user's assigned location
    const userAssignedLocation = userCheck.rows[0].location_id;
    console.log("🔍 User's assigned location:", userAssignedLocation, "Type:", typeof userAssignedLocation);
    console.log("🔍 Requested location:", location_id, "Type:", typeof location_id);
    
    // Convert both to integers for comparison
    const userLocInt = userAssignedLocation ? parseInt(userAssignedLocation) : null;
    const reqLocInt = parseInt(location_id);
    
    console.log("🔍 After conversion - User location:", userLocInt, "Requested location:", reqLocInt);
    
    // Location validation is now optional - allow assignment to any location
    // (Users can assign items to any location, not just their assigned one)
    console.log("⚠️ Location validation skipped - users can assign to any location");

    // Check if location exists
    console.log("🔍 Checking if location exists...");
    const locationCheck = await pool.query(
      "SELECT * FROM location_master WHERE id = $1",
      [location_id]
    );

    if (locationCheck.rows.length === 0) {
      console.log("❌ Location not found with ID:", location_id);
      return res.status(404).json({
        success: false,
        message: "Location not found",
      });
    }
    
    console.log("✅ Location found:", locationCheck.rows[0].location_name);

    // Generate unique batch ID for this assignment request
    const batchId = generateBatchId();
    console.log("🎯 Generated batch ID:", batchId);

    // Start transaction
    console.log("🔄 Starting transaction...");
    await pool.query('BEGIN');

    try {
      let assignedCount = 0;
      let errors = [];

      // Insert items into assigned_items table
      console.log("📦 Processing items:", item_ids);
      for (const itemId of item_ids) {
        try {
          console.log(`🔍 Checking item ${itemId}...`);
          
          // Check if item exists
          const itemCheck = await pool.query(
            "SELECT * FROM item_master WHERE id = $1",
            [itemId]
          );

          if (itemCheck.rows.length === 0) {
            console.log(`❌ Item ${itemId} not found`);
            errors.push(`Item with ID ${itemId} not found`);
            continue;
          }
          
          console.log(`✅ Item ${itemId} found:`, itemCheck.rows[0].item_name);

          // Insert into assigned_items table with batch ID
          console.log(`📝 Inserting assignment for item ${itemId} with batch ${batchId}...`);
          const insertResult = await pool.query(`
            INSERT INTO assigned_items (item_id, location_id, user_id, quantity, status, assigned_at, assembly_id)
            VALUES ($1, $2, $3, $4, 'assigned', NOW(), $5)
            RETURNING *
          `, [itemId, location_id, userId, quantity, batchId]);
          
          console.log(`✅ Assignment created:`, insertResult.rows[0]);
          
          // ✅ CHANGE 1: Decrease stock
          console.log(`📉 Decreasing stock for item ${itemId} by ${quantity}...`);
          const stockUpdate = await pool.query(`
            UPDATE stock 
            SET quantity = quantity - $1, updated_at = NOW()
            WHERE item_id = $2 AND location_id = $3
            RETURNING *
          `, [quantity, itemId, location_id]);
          
          if (stockUpdate.rows.length > 0) {
            console.log(`✅ Stock decreased:`, stockUpdate.rows[0]);
          } else {
            console.log(`⚠️ No stock record found for item ${itemId} at location ${location_id}`);
          }
          
          // ✅ CHANGE 1: Insert into stock_movements (audit trail)
          console.log(`📝 Recording stock movement for item ${itemId}...`);
          await pool.query(`
            INSERT INTO stock_movements (item_id, location_id, movement_type, quantity)
            VALUES ($1, $2, 'ISSUED', $3)
          `, [itemId, location_id, quantity]);
          
          console.log(`✅ Stock movement recorded`);
          assignedCount++;
          
        } catch (error) {
          console.error(`❌ Error assigning item ${itemId}:`, error.message);
          errors.push(`Error assigning item ${itemId}: ${error.message}`);
        }
      }

      console.log("🔄 Committing transaction...");
      await pool.query('COMMIT');

      console.log(`✅ Successfully assigned ${assignedCount} items`);
      console.log("📊 Errors:", errors);

      const response = {
        success: true,
        message: `Successfully assigned ${assignedCount} items`,
        assigned_count: assignedCount,
        assembly_id: batchId,
        errors: errors.length > 0 ? errors : null
      };
      
      console.log("📤 Sending response:", response);
      return res.status(200).json(response);

    } catch (error) {
      console.log("🔄 Rolling back transaction...");
      await pool.query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error("❌ Error assigning items:", error.message);
    console.error("❌ Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error assigning items",
      error: error.message,
    });
  }
});

// GET ASSIGNMENT HISTORY API - Get all assignments including returned (Fixed data type issue)
app.get("/api/assignment-history", async (req, res) => {
  console.log("✅ Get Assignment History API called");
  
  try {
    const { user_id } = req.query;
    
    console.log("📊 User ID filter:", user_id, "Type:", typeof user_id);
    
    let query = `
      SELECT 
        ai.id,
        ai.item_id,
        ai.location_id,
        ai.user_id,
        ai.assigned_at,
        ai.returned_at,
        ai.status,
        ai.quantity,
        ai.assembly_id,
        im.item_name,
        im.category,
        lm.location_name,
        ru.name as user_name,
        ru.email as user_email
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      LEFT JOIN registeredusers ru ON ai.user_id = ru.id
    `;
    
    let queryParams = [];
    let whereConditions = [];
    let paramIndex = 1;
    
    if (user_id && user_id !== 'undefined' && user_id !== '') {
      whereConditions.push(`ai.user_id = $${paramIndex}`);
      queryParams.push(parseInt(user_id)); // Convert to integer
      paramIndex++;
    }
    
    // Add WHERE clause if we have conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }
    
    query += ` ORDER BY ai.assigned_at DESC`;
    
    console.log("🔍 Query:", query);
    console.log("📋 Params:", queryParams);
    console.log("📋 Param types:", queryParams.map(p => typeof p));
    
    const result = await pool.query(query, queryParams);

    console.log(`📋 Found ${result.rows.length} assignment records`);
    console.log(result.rows);
    

    return res.status(200).json({
      success: true,
      assignments: result.rows,
      total: result.rows.length
    });

  } catch (error) {
    console.error("❌ Error fetching assignment history:", error.message);
    console.error("❌ Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching assignment history",
      error: error.message,
    });
  }
});

// SIMPLE GET ALL ASSIGNED ITEMS API - No filters, just basic data
app.get("/api/assigned-items-simple", async (req, res) => {
  console.log("✅ Get All Assigned Items (Simple) API called");
  
  try {
    const query = `
      SELECT 
        ai.id,
        ai.item_id,
        ai.location_id,
        ai.user_id,
        ai.quantity,
        ai.status,
        ai.assigned_at,
        ai.returned_at,
        ai.assembly_id,
        im.item_name,
        lm.location_name
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      ORDER BY ai.assigned_at DESC
    `;
    
    console.log("🔍 Simple Query:", query);
    
    const result = await pool.query(query);

    console.log(`📋 Found ${result.rows.length} assigned items (simple)`);

    return res.status(200).json({
      success: true,
      items: result.rows,
      total: result.rows.length,
      message: "Simple query without joins or parameters"
    });

  } catch (error) {
    console.error("❌ Error fetching assigned items (simple):", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching assigned items (simple)",
      error: error.message,
    });
  }
});

// SAFE GET ASSIGNED ITEMS API - Uses explicit casting
app.get("/api/get-assigned-items-safe", async (req, res) => {
  console.log("✅ Get Assigned Items (Safe) API called");
  
  try {
    const { user_id, status } = req.query;
    
    console.log("📊 Raw query params:", req.query);
    
    // Build query with explicit type casting and JOINs for names
    let query = `
      SELECT 
        ai.id,
        ai.item_id,
        ai.location_id,
        ai.user_id,
        ai.assigned_at,
        ai.returned_at,
        ai.status,
        ai.quantity,
        im.item_name,
        lm.location_name
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
    `;
    
    let whereConditions = [];
    let queryParams = [];
    
    // Add user filter with explicit integer casting
    if (user_id && user_id !== 'undefined' && user_id !== '' && !isNaN(user_id)) {
      whereConditions.push(`ai.user_id = ${paramIndex}`);
      queryParams.push(parseInt(user_id)); // Convert to actual integer
      console.log("🔧 Safe API - User ID converted to integer:", parseInt(user_id));
    }
    
    // Add status filter with explicit text casting
    if (status && status !== 'undefined' && status !== '') {
      whereConditions.push(`ai.status = ${paramIndex}`);
      queryParams.push(status.toString()); // Ensure it's a string
      console.log("🔧 Safe API - Status kept as string:", status.toString());
    }
    
    // Add WHERE clause if we have conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }
    
    query += ` ORDER BY ai.assigned_at DESC`;
    
    console.log("🔍 Safe Query:", query);
    console.log("📋 Safe Params:", queryParams);
    
    const result = await pool.query(query, queryParams);

    console.log(`📋 Found ${result.rows.length} assigned items (safe)`);

    return res.status(200).json({
      success: true,
      items: result.rows,
      total: result.rows.length,
      message: "Safe query with explicit casting"
    });

  } catch (error) {
    console.error("❌ Error fetching assigned items (safe):", error.message);
    console.error("❌ Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching assigned items (safe)",
      error: error.message,
      query_params: req.query
    });
  }
});

// BULK RETURN ITEMS API - Return multiple items at once
app.post("/api/bulk-return-items", async (req, res) => {
  console.log("✅ Bulk Return Items API called");
  
  try {
    const { assignment_ids } = req.body;
    
    if (!assignment_ids || !Array.isArray(assignment_ids) || assignment_ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Assignment IDs array is required",
      });
    }

    // Start transaction
    await pool.query('BEGIN');

    try {
      // Get all assignment details before updating (for stock increase)
      const assignmentDetails = await pool.query(`
        SELECT id, item_id, location_id, user_id, quantity
        FROM assigned_items 
        WHERE id = ANY($1) AND status = 'assigned'
      `, [assignment_ids]);

      console.log(`📋 Found ${assignmentDetails.rows.length} assignments to return`);

      // Update all specified assignments to returned
      const result = await pool.query(`
        UPDATE assigned_items 
        SET status = 'returned', returned_at = NOW()
        WHERE id = ANY($1) AND status = 'assigned'
        RETURNING *
      `, [assignment_ids]);

      // ✅ BULK RETURN FIX: Increase stock for each returned item
      console.log(`📈 Increasing stock for ${result.rows.length} items...`);
      for (const assignment of assignmentDetails.rows) {
        const { item_id, location_id, quantity, id, user_id } = assignment;

        // Increase stock
        console.log(`📈 Increasing stock for item ${item_id} by ${quantity}...`);
        const stockUpdate = await pool.query(`
          UPDATE stock 
          SET quantity = quantity + $1, updated_at = NOW()
          WHERE item_id = $2 AND location_id = $3
          RETURNING *
        `, [quantity, item_id, location_id]);

        if (stockUpdate.rows.length > 0) {
          console.log(`✅ Stock increased:`, stockUpdate.rows[0]);
        } else {
          console.log(`⚠️ No stock record found for item ${item_id} at location ${location_id}`);
        }

        // Record stock movement
        console.log(`📝 Recording stock movement for item ${item_id}...`);
        await pool.query(`
          INSERT INTO stock_movements (item_id, location_id, movement_type, quantity)
          VALUES ($1, $2, 'RECEIVED', $3)
        `, [item_id, location_id, quantity]);

        console.log(`✅ Stock movement recorded`);
      }

      await pool.query('COMMIT');

      console.log(`✅ ${result.rows.length} items returned successfully with stock increased`);

      return res.status(200).json({
        success: true,
        message: `${result.rows.length} items returned successfully and stock increased`,
        returned_count: result.rows.length,
        returned_items: result.rows,
        stock_updated: true
      });

    } catch (error) {
      await pool.query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error("❌ Error bulk returning items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error bulk returning items",
      error: error.message,
    });
  }
});

// GET USER ASSIGNMENTS API - Get assignments for specific user (Fixed data type issue)
app.get("/api/user-assignments/:user_id", async (req, res) => {
  console.log("✅ Get User Assignments API called");
  
  try {
    const { user_id } = req.params;
    const { status = 'assigned' } = req.query;
    
    console.log("📊 User ID:", user_id, "Type:", typeof user_id);
    console.log("📊 Status:", status, "Type:", typeof status);
    
    let query = `
      SELECT 
        ai.id,
        ai.item_id,
        ai.location_id,
        ai.assigned_at,
        ai.returned_at,
        ai.status,
        ai.quantity,
        ai.assembly_id,
        im.item_name,
        im.category,
        lm.location_name
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
      WHERE ai.user_id = $1
    `;
    
    let queryParams = [parseInt(user_id)]; // Convert to integer
    
    if (status !== 'all') {
      query += ` AND ai.status = $2`;
      queryParams.push(status.toString()); // Ensure it's a string
    }
    
    query += ` ORDER BY ai.assigned_at DESC`;
    
    console.log("🔍 Query:", query);
    console.log("📋 Params:", queryParams);
    console.log("📋 Param types:", queryParams.map(p => typeof p));
    
    const result = await pool.query(query, queryParams);

    console.log(`📋 Found ${result.rows.length} assignments for user ${user_id}`);

    return res.status(200).json({
      success: true,
      assignments: result.rows,
      user_id: user_id,
      total: result.rows.length
    });

  } catch (error) {
    console.error("❌ Error fetching user assignments:", error.message);
    console.error("❌ Full error:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching user assignments",
      error: error.message,
    });
  }
});

// SIMPLE ASSIGN API - Alternative endpoint
app.post("/assign", async (req, res) => {
  console.log("✅ Simple Assign API called");
  
  try {
    const { item_ids, location_id, user_id, quantity = 1 } = req.body;
    
    console.log("📦 Assign Items:", { item_ids, location_id, user_id, quantity });

    // Validate required fields
    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0 || !location_id || !user_id) {
      return res.status(400).json({
        success: false,
        message: "Item IDs array, location ID, and user ID are required",
      });
    }

    // Convert user_id to integer if it's a string
    let userId = user_id;
    if (typeof user_id === 'string') {
      const match = user_id.match(/\d+/);
      userId = match ? parseInt(match[0]) : 1;
    }

    // Insert items into assigned_items table
    for (let itemId of item_ids) {
      await pool.query(`
        INSERT INTO assigned_items (item_id, location_id, user_id, quantity, status, assigned_at)
        VALUES ($1, $2, $3, $4, 'ASSIGNED', NOW())
      `, [itemId, location_id, userId, quantity]);
    }

    console.log(`✅ Successfully assigned ${item_ids.length} items`);

    return res.status(200).json({
      success: true,
      message: `Successfully assigned ${item_ids.length} items`,
      assigned_count: item_ids.length
    });

  } catch (error) {
    console.error("❌ Error assigning items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error assigning items",
      error: error.message,
    });
  }
});

// DEBUG USERS API - Check what users exist
app.get("/api/debug-users", async (req, res) => {
  console.log("✅ Debug Users API called");
  
  try {
    const result = await pool.query(`
      SELECT id, name, email, role, status, location_id 
      FROM registeredusers 
      ORDER BY id ASC
    `);
    
    console.log(`👥 Found ${result.rows.length} users in database`);
    result.rows.forEach(user => {
      console.log(`  - ID: ${user.id}, Name: ${user.name}, Email: ${user.email}, Location ID: ${user.location_id}`);
    });
    
    return res.status(200).json({
      success: true,
      users: result.rows,
      total: result.rows.length,
      message: "All users in registeredusers table with location_id"
    });
    
  } catch (error) {
    console.error("❌ Error fetching users:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching users",
      error: error.message
    });
  }
});

// CREATE USER WITH ID 1 API - Quick fix for user ID 1 issue
app.post("/api/create-user-id-1", async (req, res) => {
  console.log("✅ Create User ID 1 API called");
  
  try {
    // Check if user with ID 1 already exists
    const existingUser = await pool.query(
      "SELECT * FROM registeredusers WHERE id = 1"
    );
    
    if (existingUser.rows.length > 0) {
      console.log("⚠️ User with ID 1 already exists:", existingUser.rows[0]);
      return res.status(200).json({
        success: true,
        message: "User with ID 1 already exists",
        user: existingUser.rows[0],
        already_exists: true
      });
    }
    
    // Create user with ID 1
    const result = await pool.query(`
      INSERT INTO registeredusers (id, name, email, password, role, status, created_at, updated_at)
      VALUES (1, 'Default User', 'default@example.com', 'password123', 'USER', 'ACTIVE', NOW(), NOW())
      RETURNING id, name, email, role, status
    `);
    
    console.log("✅ User with ID 1 created:", result.rows[0]);
    
    return res.status(201).json({
      success: true,
      message: "User with ID 1 created successfully",
      user: result.rows[0],
      created: true
    });
    
  } catch (error) {
    console.error("❌ Error creating user with ID 1:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error creating user with ID 1",
      error: error.message
    });
  }
});

// DEBUG USERS WITH LOCATIONS API - Show users and their assigned locations
app.get("/api/debug-users-locations", async (req, res) => {
  console.log("✅ Debug Users with Locations API called");
  
  try {
    const result = await pool.query(`
      SELECT 
        ru.id,
        ru.name,
        ru.email,
        ru.role,
        ru.status,
        ru.location_id,
        lm.location_name
      FROM registeredusers ru
      LEFT JOIN location_master lm ON ru.location_id = lm.id
      ORDER BY ru.id ASC
    `);
    
    console.log(`👥 Found ${result.rows.length} users with location details`);
    result.rows.forEach(user => {
      console.log(`  - ID: ${user.id}, Name: ${user.name}, Email: ${user.email}, Location ID: ${user.location_id}, Location: ${user.location_name || 'NOT ASSIGNED'}`);
    });
    
    return res.status(200).json({
      success: true,
      users: result.rows,
      total: result.rows.length,
      message: "All users with their assigned locations"
    });
    
  } catch (error) {
    console.error("❌ Error fetching users with locations:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching users with locations",
      error: error.message
    });
  }
});

// DEBUG LOCATIONS API - Check what locations exist
app.get("/api/debug-locations", async (req, res) => {
  console.log("✅ Debug Locations API called");
  
  try {
    const result = await pool.query(`
      SELECT id, location_name 
      FROM location_master 
      ORDER BY id ASC
    `);
    
    console.log(`📍 Found ${result.rows.length} locations in database`);
    result.rows.forEach(location => {
      console.log(`  - ID: ${location.id}, Name: ${location.location_name}`);
    });
    
    return res.status(200).json({
      success: true,
      locations: result.rows,
      total: result.rows.length,
      message: "All locations in location_master table"
    });
    
  } catch (error) {
    console.error("❌ Error fetching locations:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching locations",
      error: error.message
    });
  }
});

// DEBUG ITEMS API - Check what items exist
app.get("/api/debug-items", async (req, res) => {
  console.log("✅ Debug Items API called");
  
  try {
    const result = await pool.query(`
      SELECT id, item_name, category 
      FROM item_master 
      ORDER BY id ASC
    `);
    
    console.log(`📦 Found ${result.rows.length} items in database`);
    result.rows.forEach(item => {
      console.log(`  - ID: ${item.id}, Name: ${item.item_name}, Category: ${item.category}`);
    });
    
    return res.status(200).json({
      success: true,
      items: result.rows,
      total: result.rows.length,
      message: "All items in item_master table"
    });
    
  } catch (error) {
    console.error("❌ Error fetching items:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error fetching items",
      error: error.message
    });
  }
});

// DEBUG TABLE STRUCTURE API
app.get("/api/debug-table-structure", async (req, res) => {
  console.log("✅ Debug Table Structure API called");
  
  try {
    // Check assigned_items table structure
    const tableStructure = await pool.query(`
      SELECT 
        column_name,
        data_type,
        is_nullable,
        column_default
      FROM information_schema.columns 
      WHERE table_name = 'assigned_items' 
      ORDER BY ordinal_position;
    `);
    
    // Get sample data
    const sampleData = await pool.query(`
      SELECT * FROM assigned_items LIMIT 3;
    `);
    
    console.log("📋 Table structure:", tableStructure.rows);
    console.log("📋 Sample data:", sampleData.rows);
    
    return res.status(200).json({
      success: true,
      table_structure: tableStructure.rows,
      sample_data: sampleData.rows,
      total_records: sampleData.rows.length
    });
    
  } catch (error) {
    console.error("❌ Error checking table structure:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error checking table structure",
      error: error.message
    });
  }
});

// GET ASSIGNED ITEMS API - Fixed to work with actual table structure
app.get("/api/get-assigned-items", async (req, res) => {
  console.log("✅ Get Assigned Items API called");
  
  try {
    const { user_id, status } = req.query;
    
    console.log("📊 Raw query params:", req.query);
    console.log("� user_id:", user_id, "Type:", typeof user_id);
    console.log("� status:", status, "Type:", typeof status);
    
    // First, let's check what columns actually exist
    const tableStructure = await pool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'assigned_items'
    `);
    
    const columns = tableStructure.rows.map(row => row.column_name);
    console.log("📋 Available columns:", columns);
    
    // Build query with JOINs to get item names and location names
    let selectColumns = [
      'ai.id',
      'ai.item_id',
      'ai.location_id', 
      'ai.user_id',
      'ai.quantity',
      'im.item_name',
      'lm.location_name'
    ];
    
    // Add optional columns if they exist
    if (columns.includes('assigned_at')) {
      selectColumns.push('ai.assigned_at');
    }
    if (columns.includes('returned_at')) {
      selectColumns.push('ai.returned_at');
    }
    if (columns.includes('status')) {
      selectColumns.push('ai.status');
    }
    if (columns.includes('assembly_id')) {
      selectColumns.push('ai.assembly_id');
    }
    
    let query = `
      SELECT ${selectColumns.join(', ')}
      FROM assigned_items ai
      LEFT JOIN item_master im ON ai.item_id = im.id
      LEFT JOIN location_master lm ON ai.location_id = lm.id
    `;
    
    let whereConditions = [];
    let queryParams = [];
    let paramIndex = 1;
    
    // Add WHERE conditions only if parameters are provided and valid
    if (user_id && user_id !== 'undefined' && user_id !== '' && !isNaN(user_id)) {
      whereConditions.push(`ai.user_id = $${paramIndex}`);
      queryParams.push(parseInt(user_id)); // Convert to actual integer
      console.log("🔧 User ID converted to integer:", parseInt(user_id));
      paramIndex++;
    }
    
    if (status && status !== 'undefined' && status !== '' && columns.includes('status')) {
      whereConditions.push(`ai.status = $${paramIndex}`);
      queryParams.push(status.toString()); // Ensure it's a string
      console.log("🔧 Status kept as string:", status.toString());
      paramIndex++;
    }
    
    // Add WHERE clause if we have conditions
    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }
    
    // Add ORDER BY only if assigned_at column exists
    if (columns.includes('assigned_at')) {
      query += ` ORDER BY ai.assigned_at DESC`;
    } else {
      query += ` ORDER BY ai.id DESC`;
    }
    
    console.log("🔍 Final Query:", query);
    console.log("📋 Final Params:", queryParams);
    
    const result = await pool.query(query, queryParams);

    console.log(`📋 Found ${result.rows.length} assigned items`);

    return res.status(200).json({
      success: true,
      items: result.rows,
      total: result.rows.length,
      available_columns: columns,
      query_used: query
    });

  } catch (error) {
    console.error("❌ Error fetching assigned items:", error.message);
    console.error("❌ Full error:", error);
    return res.status(500).json({ 
      success: false,
      message: "Error fetching assigned items",
      error: error.message,
      query_params: req.query,
      error_detail: error.detail || null
    });
  }
});

// ==================== DATABASE SETUP APIs ====================

// CREATE ASSIGNED_ITEMS TABLE API
app.post("/api/create-assigned-items-table", async (req, res) => {
  console.log("✅ Create assigned_items table API called");
  
  try {
    // Check if table exists
    const tableExists = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'assigned_items'
      );
    `);
    
    if (tableExists.rows[0].exists) {
      console.log("⚠️ Table assigned_items already exists");
      return res.status(200).json({
        success: true,
        message: "Table assigned_items already exists",
        table_exists: true
      });
    }
    
    // Create the table
    await pool.query(`
      CREATE TABLE assigned_items (
        id SERIAL PRIMARY KEY,
        item_id INTEGER NOT NULL,
        location_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        quantity INTEGER DEFAULT 1 CHECK (quantity > 0),
        status VARCHAR(20) DEFAULT 'assigned' CHECK (status IN ('assigned', 'returned')),
        assigned_at TIMESTAMP DEFAULT NOW(),
        returned_at TIMESTAMP NULL,
        
        CONSTRAINT fk_assigned_items_item 
          FOREIGN KEY (item_id) REFERENCES item_master(id) ON DELETE CASCADE,
        CONSTRAINT fk_assigned_items_location 
          FOREIGN KEY (location_id) REFERENCES location_master(id) ON DELETE CASCADE,
        CONSTRAINT fk_assigned_items_user 
          FOREIGN KEY (user_id) REFERENCES registeredusers(id) ON DELETE CASCADE
      );
    `);
    
    // Create indexes
    await pool.query(`
      CREATE INDEX idx_assigned_items_user_id ON assigned_items(user_id);
      CREATE INDEX idx_assigned_items_item_id ON assigned_items(item_id);
      CREATE INDEX idx_assigned_items_location_id ON assigned_items(location_id);
      CREATE INDEX idx_assigned_items_status ON assigned_items(status);
    `);
    
    console.log("✅ Table assigned_items created successfully");
    
    return res.status(201).json({
      success: true,
      message: "Table assigned_items created successfully",
      table_created: true
    });
    
  } catch (error) {
    console.error("❌ Error creating table:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error creating table",
      error: error.message
    });
  }
});

// CHECK DATABASE TABLES API
app.get("/api/check-tables", async (req, res) => {
  console.log("✅ Check tables API called");
  
  try {
    const result = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `);
    
    const tables = result.rows.map(row => row.table_name);
    
    console.log("📋 Found tables:", tables);
    
    return res.status(200).json({
      success: true,
      tables: tables,
      assigned_items_exists: tables.includes('assigned_items')
    });
    
  } catch (error) {
    console.error("❌ Error checking tables:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error checking tables",
      error: error.message
    });
  }
});

// TEST ASSIGN ITEM API (Simple version for testing)
app.post("/api/test-assign", async (req, res) => {
  console.log("✅ Test Assign API called");
  
  try {
    const { item_id, location_id, user_id, quantity = 1 } = req.body;
    
    console.log("📦 Test assign data:", { item_id, location_id, user_id, quantity });

    // Validate required fields
    if (!item_id || !location_id || !user_id) {
      return res.status(400).json({
        success: false,
        message: "item_id, location_id, and user_id are required",
      });
    }

    // Simple insert without foreign key checks for testing
    const result = await pool.query(`
      INSERT INTO assigned_items (item_id, location_id, user_id, quantity, status, assigned_at)
      VALUES ($1, $2, $3, $4, 'ASSIGNED', NOW())
      RETURNING *
    `, [item_id, location_id, user_id, quantity]);

    console.log("✅ Test assignment created:", result.rows[0]);

    return res.status(201).json({
      success: true,
      message: "Test assignment created successfully",
      assignment: result.rows[0]
    });

  } catch (error) {
    console.error("❌ Error in test assign:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error creating test assignment",
      error: error.message,
      details: error.detail || null
    });
  }
});

// ✅ CHANGE 3: ASSIGNMENT SUMMARY API - Get assignment history stats
app.get("/api/assignment-summary", async (req, res) => {
  console.log("✅ Assignment Summary API called");
  
  try {
    const { user_id } = req.query;
    
    console.log("� Getting assignment summary for user:", user_id);

    // Validate required fields
    if (!user_id) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    // Convert user_id to integer
    const userId = parseInt(user_id);

    // Check if user exists
    const userCheck = await pool.query(
      "SELECT * FROM registeredusers WHERE id = $1",
      [userId]
    );

    if (userCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    console.log("✅ User found:", userCheck.rows[0].name);

    // Get assignment summary with item details
   const summaryQuery = `
  SELECT 
    ai.item_id,
    im.item_name,
    SUM(CASE WHEN LOWER(ai.status) = 'assigned' THEN ai.quantity ELSE 0 END) as assigned_qty,
    SUM(CASE WHEN LOWER(ai.status) = 'returned' THEN ai.quantity ELSE 0 END) as returned_qty,
    SUM(CASE WHEN LOWER(ai.status) = 'assigned' THEN ai.quantity ELSE 0 END) - 
    SUM(CASE WHEN LOWER(ai.status) = 'returned' THEN ai.quantity ELSE 0 END) as remaining_qty
  FROM assigned_items ai
  JOIN item_master im ON ai.item_id = im.id
  WHERE ai.user_id = $1
  GROUP BY ai.item_id, im.item_name
  ORDER BY ai.item_id ASC
`;

    const summaryResult = await pool.query(summaryQuery, [userId]);

    console.log(`📋 Found ${summaryResult.rows.length} items in assignment history`);

    // Calculate totals
    let totalAssigned = 0;
    let totalReturned = 0;
    let stillIssued = 0;

    summaryResult.rows.forEach(row => {
      totalAssigned += parseInt(row.assigned_qty) || 0;
      totalReturned += parseInt(row.returned_qty) || 0;
      stillIssued += parseInt(row.remaining_qty) || 0;
    });

    console.log("📊 Summary:", { totalAssigned, totalReturned, stillIssued });

    return res.status(200).json({
      success: true,
      user_id: userId,
      user_name: userCheck.rows[0].name,
      total_assigned: totalAssigned,
      total_returned: totalReturned,
      still_issued: stillIssued,
      details: summaryResult.rows.map(row => ({
        item_id: row.item_id,
        item_name: row.item_name,
        assigned_qty: parseInt(row.assigned_qty) || 0,
        returned_qty: parseInt(row.returned_qty) || 0,
        remaining_qty: parseInt(row.remaining_qty) || 0
      })),
      message: "Assignment summary retrieved successfully"
    });

  } catch (error) {
    console.error("❌ Error getting assignment summary:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error getting assignment summary",
      error: error.message,
    });
  }
});

// ✅ INVENTORY SUMMARY API - Get inventory summary with stock movements
app.get("/api/inventory-summary", async (req, res) => {
  console.log("✅ Inventory Summary API called");
  
  try {
    const query = `
      SELECT 
        im.id,
        im.item_name,
        COALESCE(s.quantity, 0) as quantity,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'ISSUED' THEN sm.quantity ELSE 0 END), 0) as issued,
        COALESCE(SUM(CASE WHEN sm.movement_type = 'RETURNED' THEN sm.quantity ELSE 0 END), 0) as returned
      FROM item_master im
      LEFT JOIN stock s ON s.item_id = im.id
      LEFT JOIN stock_movements sm ON sm.item_id = im.id
      GROUP BY im.id, im.item_name, s.quantity
      ORDER BY im.id
    `;
    
    const result = await pool.query(query);
    
    const data = result.rows.map(row => {
      const quantity = parseInt(row.quantity) || 0;
      const issued = parseInt(row.issued) || 0;
      const returned = parseInt(row.returned) || 0;
      const available = quantity + returned - issued;
      
      return {
        item_id: row.id,
        item_name: row.item_name,
        quantity: quantity,
        issued: issued,
        returned: returned,
        available: available
      };
    });
    
    console.log(`✅ Inventory summary generated for ${data.length} items`);
    
    return res.status(200).json({
      success: true,
      data: data,
      total_items: data.length
    });
    
  } catch (err) {
    console.error("❌ Error getting inventory summary:", err.message);
    return res.status(500).json({
      success: false,
      message: "Error getting inventory summary",
      error: err.message
    });
  }
});


// DEBUG: Check which tables exist in database
app.get("/api/debug-tables", async (req, res) => {
  console.log("✅ Debug Tables API called");
  
  try {
    const result = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name ASC
    `);
    
    const tables = result.rows.map(row => row.table_name);
    console.log("� Tables in database:", tables);
    
    // Check for required tables
    const requiredTables = ['assigned_items', 'stock', 'stock_movements', 'item_master', 'location_master', 'registeredusers'];
    const missingTables = requiredTables.filter(t => !tables.includes(t));
    
    return res.status(200).json({
      success: true,
      all_tables: tables,
      total_tables: tables.length,
      required_tables: requiredTables,
      missing_tables: missingTables,
      all_required_exist: missingTables.length === 0
    });
    
  } catch (error) {
    console.error("❌ Error checking tables:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error checking tables",
      error: error.message
    });
  }
});

// CHECK BATCH IDs API - For testing
app.get("/api/check-batch-ids", async (req, res) => {
  console.log("✅ Check Batch IDs API called");
  
  try {
    const result = await pool.query(`
      SELECT assembly_id, COUNT(*) as count 
      FROM assigned_items 
      WHERE assembly_id IS NOT NULL 
      GROUP BY assembly_id 
      ORDER BY MAX(assigned_at) DESC
    `);
    
    console.log(`📊 Found ${result.rows.length} batches`);
    
    return res.status(200).json({
      success: true,
      batches: result.rows,
      total_batches: result.rows.length
    });
    
  } catch (error) {
    console.error("❌ Error checking batch IDs:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error checking batch IDs",
      error: error.message
    });
  }
});

// START SERVER
app.listen(3000, () => {
  console.log("🚀 API running at http://localhost:3000");
  console.log("📡 Make sure your phone is on the same WiFi network");
  console.log("💻 Your computer IP should be in config/api.ts");
  console.log("\n🔧 Database Setup URLs:");
  console.log("📋 Check tables: GET http://localhost:3000/api/check-tables");
  console.log("🏗️ Create table: POST http://localhost:3000/api/create-assigned-items-table");
  console.log("🧪 Test assign: POST http://localhost:3000/api/test-assign");
});

pool.connect()
  .then(() => {
    console.log("✅ PostgreSQL Connected");
    console.log("🔍 Database: Authentication");
    console.log("👤 User: postgres");
  })
  .catch(err => console.error("❌ DB Connection Error:", err));





// DEBUG: Check assignments for specific user
app.get("/api/debug-user-assignments/:user_id", async (req, res) => {
  console.log("✅ Debug User Assignments API called");
  
  try {
    const { user_id } = req.params;
    const userId = parseInt(user_id);
    
    console.log("🔍 Checking assignments for user:", userId);
    
    // Check assigned_items
    const assignedResult = await pool.query(`
      SELECT * FROM assigned_items WHERE user_id = $1
    `, [userId]);
    
    console.log(`📋 Found ${assignedResult.rows.length} rows in assigned_items`);
    
    // Check assembly_items (old table)
    const assemblyResult = await pool.query(`
      SELECT * FROM assembly_items WHERE user_id = $1
    `, [userId]);
    
    console.log(`📋 Found ${assemblyResult.rows.length} rows in assembly_items`);
    
    return res.status(200).json({
      success: true,
      user_id: userId,
      assigned_items_count: assignedResult.rows.length,
      assigned_items: assignedResult.rows,
      assembly_items_count: assemblyResult.rows.length,
      assembly_items: assemblyResult.rows
    });
    
  } catch (error) {
    console.error("❌ Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Error checking assignments",
      error: error.message
    });
  }
});


// app.post("/api/assigning", async (req, res) => {
//   console.log("Assign API called");

//   try {
//     const { metadata, assignment_id, user_id } = req.body;

//     // Validation
//     if (!metadata || !assignment_id || !user_id) {
//       return res.status(400).json({
//         success: false,
//         message: "metadata, status, user_id required"
//       });
//     }
// const statusForAssignment= "assigned";
//     const result = await pool.query(`
//       INSERT INTO assignment_history 
//       (assignment_id,assigned_items_metadata, status, user_id, created_at, updated_at)
//       VALUES ($1, $2, $3,$4, NOW(), NOW())
//       RETURNING *
//     `, [ assignment_id,JSON.stringify(metadata), statusForAssignment, user_id]);

//     res.status(201).json({
//       success: true,
//       message: "Assignment created successfully",
//       data: result.rows[0]
//     });

//   } catch (error) {
//     console.error("Error creating assignment:", error);
//     res.status(500).json({
//       success: false,
//       message: "Error creating assignment"
//     });
//   }
// });



// app.get("/api/fetch_item_id", async (req, res) => {
//   try {
//     const result = await pool.query(`
//       SELECT id FROM item_master ORDER BY id
//     `);

//     res.json({
//       success: true,
//       items: result.rows
//     });

//   } catch (error) {
//     console.error("Error fetching item ids:", error);
//     res.status(500).json({
//       success: false,
//       message: "Error fetching item ids"
//     });
//   }
// });




// app.post("/api/returning", async (req, res) => {
//   try {
//     const { assignment_id, items, user_id } = req.body;

//     let itemsWithId = [];

//     for (const item of items) {
//       // item_master me check karo id exist karti hai ya nahi
//       const itemCheck = await pool.query(
//         "SELECT id FROM item_master WHERE id = $1",
//         [item.item_id]
//       );

//       if (itemCheck.rows.length === 0) {
//         return res.status(400).json({
//           success: false,
//           message: `Invalid item_id: ${item.item_id}`
//         });
//       }

//       itemsWithId.push({
//         id: item.item_id,
//         qty: item.qty
//       });
//     }

//     // Insert return data into assignment_history
//     const query = `
//       INSERT INTO assignment_history
//       (assignment_id, return_items_metadata, status, user_id)
//       VALUES ($1, $2, 'returned', $3)
//       RETURNING *;
//     `;

//     const values = [
//       assignment_id,
//       JSON.stringify(itemsWithId),
//       user_id
//     ];

//     const result = await pool.query(query, values);

//     res.json({
//       success: true,
//       data: result.rows[0],
//       returned_items: itemsWithId
//     });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false });
//   }
// });


// app.post("/api/assigning", async (req, res) => {
//   const client = await pool.connect();

//   try {
//     const { assignment_id, items, user_id } = req.body;

//     await client.query("BEGIN");

//     let itemsWithId = [];

//     // ✅ Validate Items
//     for (const item of items) {
//       const itemCheck = await client.query(
//         "SELECT id FROM item_master WHERE id = $1",
//         [item.item_id]
//       );

//       if (itemCheck.rows.length === 0) {
//         await client.query("ROLLBACK");
//         return res.status(400).json({
//           success: false,
//           message: `Invalid item_id: ${item.item_id}`
//         });
//       }

//       itemsWithId.push({
//         id: item.item_id,
//         qty: item.qty
//       });
//     }

//     // ✅ STOCK CHECK + MINUS
//     for (const item of itemsWithId) {
//       const stockCheck = await client.query(
//         "SELECT quantity FROM stock WHERE item_id = $1",
//         [item.id]
//       );

//       if (stockCheck.rows.length === 0) {
//         await client.query("ROLLBACK");
//         return res.status(400).json({
//           success: false,
//           message: `Stock not available for item_id ${item.id}`
//         });
//       }

//       if (stockCheck.rows[0].quantity < item.qty) {
//         await client.query("ROLLBACK");
//         return res.status(400).json({
//           success: false,
//           message: `Not enough stock for item_id ${item.id}`
//         });
//       }

//       // 🔥 STOCK MINUS
//       await client.query(
//         "UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE item_id = $2",
//         [item.qty, item.id]
//       );
//     }

//     // ✅ Assignment insert/update
//     const existing = await client.query(
//       "SELECT * FROM assignment_history WHERE assignment_id = $1",
//       [assignment_id]
//     );

//     let result;

//     if (existing.rows.length > 0) {
//       result = await client.query(
//         `UPDATE assignment_history
//          SET assigned_items_metadata =
//          COALESCE(assigned_items_metadata, '[]'::jsonb) || $1::jsonb,
//          status = 'assigned',
//          user_id = $2,
//          updated_at = CURRENT_TIMESTAMP
//          WHERE assignment_id = $3
//          RETURNING *`,
//         [JSON.stringify(itemsWithId), user_id, assignment_id]
//       );
//     } else {
//       result = await client.query(
//         `INSERT INTO assignment_history
//          (assignment_id, assigned_items_metadata, status, user_id)
//          VALUES ($1, $2, 'assigned', $3)
//          RETURNING *`,
//         [assignment_id, JSON.stringify(itemsWithId), user_id]
//       );
//     }

//     // ✅ History logs
//     for (const item of itemsWithId) {
//       await client.query(
//         `INSERT INTO history_logs
//          (assignment_id, item_id, qty, action, user_id)
//          VALUES ($1, $2, $3, 'assigned', $4)`,
//         [assignment_id, item.id, item.qty, user_id]
//       );
//     }

//     await client.query("COMMIT");

//     res.json({
//       success: true,
//       data: result.rows[0],
//       items: itemsWithId
//     });

//   } catch (err) {
//     await client.query("ROLLBACK");
//     console.error(err);
//     res.status(500).json({ success: false });
//   } finally {
//     client.release();
//   }
// });
// app.get("/api/get-assigning", async (req, res) => {
//   try {
//     const { user_id } = req.query;
    
//     const result = await pool.query(
//       `SELECT 
//         ah.assignment_id,
//         ah.assigned_items_metadata as items,
//         ah.return_items_metadata as returned_items,
//         ah.status,
//         ah.user_id,
//         ah.created_at as assigned_at,
//         ah.updated_at
//       FROM assignment_history ah
//       WHERE ah.user_id = $1 
//       ORDER BY ah.created_at DESC`,
//       [user_id]
//     );

//     if (result.rows.length === 0) {
//       return res.json({
//         success: true,
//         assignments: []
//       });
//     }

//     // Transform data to match frontend expectations
//     const assignments = [];
    
//     for (const row of result.rows) {
//       if (row.items && Array.isArray(row.items)) {
//         for (const item of row.items) {
//           // Get item name from item_master
//           const itemResult = await pool.query(
//             `SELECT item_name FROM item_master WHERE id = $1`,
//             [item.id]
//           );
          
//           const itemName = itemResult.rows.length > 0 
//             ? itemResult.rows[0].item_name 
//             : 'Unknown';
          
//           assignments.push({
//             id: row.assignment_id,
//             assignment_id: row.assignment_id,
//             item_id: item.id,
//             item_name: itemName,
//             qty: item.qty,
//             quantity: item.qty,
//             status: row.status,
//             user_id: row.user_id,
//             assigned_at: row.assigned_at,
//             location_name: 'Unknown'
//           });
//         }
//       }
//     }

//     res.json({
//       success: true,
//       assignments: assignments
//     });
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false });
//   }
// });

// app.post("/api/assigning", async (req, res) => {
//   const client = await pool.connect();

//   try {
//     const { assignment_id, items, user_id, location_id } = req.body;

//     await client.query("BEGIN");

//     let itemsWithId = [];

//     for (const item of items) {

//       // ✅ DIRECT item_id use karo
//       const item_id = item.item_id || item.id;

//       if (!item_id) {
//         throw new Error("item_id missing from frontend");
//       }

//       // ✅ stock check
//       const stockCheck = await client.query(
//         "SELECT quantity FROM stock WHERE item_id = $1",
//         [item_id]
//       );

//       if (stockCheck.rows.length === 0) {
//         throw new Error("Stock not found");
//       }

//       if (stockCheck.rows[0].quantity < item.qty) {
//         throw new Error("Not enough stock");
//       }

//       // ✅ stock reduce
//       await client.query(
//         "UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2",
//         [item.qty, item_id]
//       );

//       itemsWithId.push({
//         item_id,
//         qty: item.qty
//       });
//     }

//     // assignment insert/update
//     const existing = await client.query(
//       "SELECT * FROM assignment_history WHERE assignment_id = $1",
//       [assignment_id]
//     );

//     let result;

//     if (existing.rows.length > 0) {
//       result = await client.query(`
//         UPDATE assignment_history
//         SET assigned_items_metadata = 
//             COALESCE(assigned_items_metadata, '[]'::jsonb) || $1::jsonb,
//             status = 'assigned',
//             user_id = $2,
//             location_id = $4,
//             updated_at = CURRENT_TIMESTAMP
//         WHERE assignment_id = $3
//         RETURNING *`,
//         [JSON.stringify(itemsWithId), user_id, assignment_id, location_id]
//       );
//     } else {
//       result = await client.query(`
//         INSERT INTO assignment_history
//         (assignment_id, assigned_items_metadata, status, user_id, location_id)
//         VALUES ($1, $2, 'assigned', $3, $4)
//         RETURNING *`,
//         [assignment_id, JSON.stringify(itemsWithId), user_id, location_id]
//       );
//     }

//     // history + ledger
//     for (const item of itemsWithId) {

//       await client.query(`
//         INSERT INTO history_logs
//         (assignment_id, item_id, qty, action, user_id)
//         VALUES ($1, $2, $3, 'assigned', $4)`,
//         [assignment_id, item.item_id, item.qty, user_id]
//       );

//       await client.query(`
//         INSERT INTO item_ledger
//         (item_id, qty, action, date)
//         VALUES ($1, $2, 'assign', CURRENT_TIMESTAMP)`,
//         [item.item_id, -item.qty]
//       );
//     }

//     await client.query("COMMIT");

//     res.json({
//       success: true,
//       data: result.rows[0],
//       items: itemsWithId
//     });

//   } catch (err) {
//     await client.query("ROLLBACK");
//     console.error(err);
//     res.status(500).json({ success: false, message: err.message });
//   } finally {
//     client.release();
//   }
// });

// app.get("/api/get-assigning", async (req, res) => {
//   try {
//     const { user_id } = req.query;

//     const result = await pool.query(
//       `SELECT 
//         ah.assignment_id,
//         ah.assigned_items_metadata as items,
//         ah.return_items_metadata as returned_items,
//         ah.status,
//         ah.user_id,
//         ah.location_id,
//         l.location_name,
//         ah.created_at as assigned_at,
//         ah.updated_at
//       FROM assignment_history ah
//       LEFT JOIN location_master l ON l.id = ah.location_id
//       WHERE ah.user_id = $1 
//       ORDER BY ah.created_at DESC`,
//       [user_id]
//     );

//     const assignments = [];

//     for (const row of result.rows) {
//       if (row.items && Array.isArray(row.items)) {
//         for (const item of row.items) {

//           // 🔥 FIX HERE
//           const itemId = item.item_id || item.id;

//           const itemResult = await pool.query(
//             `SELECT item_name, category 
//              FROM item_master 
//              WHERE id = $1`,
//             [itemId]
//           );

//           assignments.push({
//             assignment_id: row.assignment_id,
//             item_id: itemId,
//             item_name: itemResult.rows[0]?.item_name || 'Unknown',
//             category: itemResult.rows[0]?.category || 'Unknown',
//             qty: item.qty,
//             status: row.status,
//             user_id: row.user_id,
//             assigned_at: row.assigned_at,
//             location_id: row.location_id,
//             location_name: row.location_name || 'Unknown'
//           });
//         }
//       }
//     }

//     res.json({
//       success: true,
//       assignments
//     });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false });
//   }
// });
app.get("/api/get-assigning", async (req, res) => {
  try {
    const { user_id } = req.query;

    const result = await pool.query(
      `SELECT 
        ah.assignment_id,
        ah.assigned_items_metadata as items,
        ah.return_items_metadata as returned_items,
        ah.status,
        ah.user_id,
        ah.location_id,
        l.location_name,
        ah.created_at as assigned_at,
        ah.updated_at
      FROM assignment_history ah
      LEFT JOIN location_master l ON l.id = ah.location_id
      WHERE ah.user_id = $1 
      ORDER BY ah.created_at DESC`,
      [user_id]
    );

    const assignments = [];

    for (const row of result.rows) {
      const locationName = row.location_name || "Unknown";

      if (row.items && Array.isArray(row.items)) {
        for (const item of row.items) {

          const itemId = item.item_id || item.id;

          const itemResult = await pool.query(
            `SELECT item_name, category 
             FROM item_master 
             WHERE id = $1`,
            [itemId]
          );

          assignments.push({
            assignment_id: row.assignment_id,
            item_id: itemId,
            item_name: itemResult.rows[0]?.item_name || 'Unknown',
            category: itemResult.rows[0]?.category || 'Unknown',
            qty: item.qty,
            status: row.status,
            user_id: row.user_id,
            assigned_at: row.assigned_at,
            location_id: row.location_id,
            location_name: locationName   // ✅ FIX
          });
        }
      }
    }

    res.json({
      success: true,
      assignments
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false });
  }
});

app.post("/api/assigning", async (req, res) => {
  const client = await pool.connect();

  try {
    const { assignment_id, items, user_id, location_id } = req.body;

    await client.query("BEGIN");

    let itemsWithId = [];

    // ✅ Validate Items
    for (const item of items) {
      const itemCheck = await client.query(
        "SELECT id FROM item_master WHERE id = $1",
        [item.item_id]
      );

      if (itemCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: `Invalid item_id: ${item.item_id}`
        });
      }

      itemsWithId.push({
        id: item.item_id,
        qty: item.qty
      });
    }

    // ✅ STOCK CHECK + MINUS
    for (const item of itemsWithId) {
      const stockCheck = await client.query(
        "SELECT quantity FROM stock WHERE item_id = $1",
        [item.id]
      );

      if (stockCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: `Stock not available for item_id ${item.id}`
        });
      }

      if (stockCheck.rows[0].quantity < item.qty) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: `Not enough stock for item_id ${item.id}`
        });
      }

      // 🔥 STOCK MINUS
      await client.query(
        "UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE item_id = $2",
        [item.qty, item.id]
      );
    }

    // ✅ Assignment insert/update
    const existing = await client.query(
      "SELECT * FROM assignment_history WHERE assignment_id = $1",
      [assignment_id]
    );

    let result;

    if (existing.rows.length > 0) {
      result = await client.query(
        `UPDATE assignment_history
         SET assigned_items_metadata =
         COALESCE(assigned_items_metadata, '[]'::jsonb) || $1::jsonb,
         status = 'assigned',
         user_id = $2,
         location_id = $3,
         updated_at = CURRENT_TIMESTAMP
         WHERE assignment_id = $4
         RETURNING *`,
        [JSON.stringify(itemsWithId), user_id, location_id, assignment_id]
      );
    } else {
      result = await client.query(
        `INSERT INTO assignment_history
         (assignment_id, assigned_items_metadata, status, user_id, location_id)
         VALUES ($1, $2, 'assigned', $3, $4)
         RETURNING *`,
        [assignment_id, JSON.stringify(itemsWithId), user_id, location_id]
      );
    }

    // ✅ History logs
    for (const item of itemsWithId) {
      await client.query(
        `INSERT INTO history_logs
         (assignment_id, item_id, qty, action, user_id, location_id)
         VALUES ($1, $2, $3, 'assigned', $4, $5)`,
        [assignment_id, item.id, item.qty, user_id, location_id]
      );
    }

    await client.query("COMMIT");

    res.json({
      success: true,
      message: "Items Assigned Successfully",
      data: result.rows[0],
      items: itemsWithId
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({
      success: false,
      message: "Server Error"
    });
  } finally {
    client.release();
  }
});
// app.post("/api/returning", async (req, res) => {
//   try {
//     const { assignment_id, items, user_id } = req.body;

//     let itemsWithId = [];

//     for (const item of items) {
//       const itemCheck = await pool.query(
//         "SELECT id FROM item_master WHERE id = $1",
//         [item.item_id]
//       );

//       if (itemCheck.rows.length === 0) {
//         return res.status(400).json({
//           success: false,
//           message: `Invalid item_id: ${item.item_id}`
//         });
//       }

//       itemsWithId.push({
//         id: item.item_id,
//         qty: item.qty
//       });
//     }

//     // Check assignment exist
//     const existing = await pool.query(
//       "SELECT * FROM assignment_history WHERE assignment_id = $1",
//       [assignment_id]
//     );

//     if (existing.rows.length === 0) {
//       return res.status(404).json({
//         success: false,
//         message: "Assignment not found"
//       });
//     }

//    const updateQuery = `
//   UPDATE assignment_history
//   SET return_items_metadata = 
//       COALESCE(return_items_metadata, '[]'::jsonb) || $1::jsonb,
//       status = 'returned',
//       updated_at = CURRENT_TIMESTAMP
//   WHERE assignment_id = $2
//   RETURNING *;
// `;

//     const result = await pool.query(updateQuery, [
//       JSON.stringify(itemsWithId),
//       assignment_id
//     ]);

//     // Insert return logs
// for (const item of itemsWithId) {
//   await pool.query(
//     `INSERT INTO history_logs 
//      (assignment_id, item_id, qty, action, user_id)
//      VALUES ($1, $2, $3, 'returned', $4)`,
//     [assignment_id, item.id, item.qty, user_id]
//   );
// }

//     res.json({
//       success: true,
//       data: result.rows[0],
//       returned_items: itemsWithId
//     });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false });
//   }
// });

app.post("/api/returning", async (req, res) => {
  try {
    const { assignment_id, items, user_id } = req.body;
    let itemsWithId = [];
    
    for (const item of items) {
      const itemCheck = await pool.query("SELECT id FROM item_master WHERE id = $1", [item.item_id]);
      if (itemCheck.rows.length === 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid item_id: ${item.item_id}`
        });
      }
      itemsWithId.push({
        id: item.item_id,
        qty: item.qty
      });
    }

    const existing = await pool.query("SELECT * FROM assignment_history WHERE assignment_id = $1", [assignment_id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found"
      });
    }

    const updateQuery = `UPDATE assignment_history
      SET return_items_metadata = COALESCE(return_items_metadata, '[]'::jsonb) || $1::jsonb,
          status = 'returned',
          updated_at = CURRENT_TIMESTAMP
      WHERE assignment_id = $2
      RETURNING *;`;
    
    const result = await pool.query(updateQuery, [JSON.stringify(itemsWithId), assignment_id]);

    // Insert return logs with lowercase 'returned'

// 🔼 STOCK UPDATE (ADD BACK)
for (const item of itemsWithId) {

  const stockCheck = await pool.query(
    "SELECT quantity FROM stock WHERE item_id = $1",
    [item.id]
  );

  if (stockCheck.rows.length === 0) {
    // Agar stock record nahi hai to create karo
    await pool.query(
      "INSERT INTO stock (item_id, quantity, created_at, updated_at) VALUES ($1, $2, NOW(), NOW())",
      [item.id, item.qty]
    );
  } else {
    // 🔥 STOCK PLUS
    await pool.query(
      "UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE item_id = $2",
      [item.qty, item.id]
    );
  }
}

    for (const item of itemsWithId) {

      
      await pool.query(
        `INSERT INTO history_logs (assignment_id, item_id, qty, action, user_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [assignment_id, item.id, item.qty, 'returned', user_id]
      );
    }

    res.json({
      success: true,
      data: result.rows[0],
      returned_items: itemsWithId
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false });
  }
});



app.get("/api/full-history", async (req, res) => {
  try {
    const { user_id } = req.query;
    
    // Get ALL assignments for this user (remove LIMIT 1)
    const assignmentsResult = await pool.query(
      `SELECT assignment_id FROM assignment_history WHERE user_id = $1 ORDER BY created_at DESC`,
      [user_id]
    );

    if (assignmentsResult.rows.length === 0) {
      return res.json({
        success: true,
        assignments: []
      });
    }

    // Get history for ALL assignments
    const allAssignments = [];
    
    for (const row of assignmentsResult.rows) {
      const assignment_id = row.assignment_id;
      
      const result = await pool.query(
        `SELECT al.assignment_id, al.item_id, im.item_name, al.qty, al.action, al.user_id, al.created_at
         FROM history_logs al
         LEFT JOIN item_master im ON im.id = al.item_id
         WHERE al.assignment_id = $1
         ORDER BY al.created_at ASC`,
        [assignment_id]
      );

      if (result.rows.length > 0) {
        const assignmentResult = await pool.query(
          `SELECT created_at, updated_at FROM assignment_history WHERE assignment_id = $1`,
          [assignment_id]
        );
        
        const assignmentDates = assignmentResult.rows[0];
        const assignedItems = result.rows.filter(r => r.action?.toLowerCase() === 'assigned');
        const returnedItems = result.rows.filter(r => r.action?.toLowerCase() === 'returned');

        let totalAssigned = 0;
        let totalReturned = 0;
        
        result.rows.forEach(r => {
          if (r.action?.toLowerCase() === 'assigned') totalAssigned += r.qty;
          if (r.action?.toLowerCase() === 'returned') totalReturned += r.qty;
        });

        allAssignments.push({
          assignment_id: assignment_id,
          assigned_date: assignmentDates.created_at,
          returned_date: assignmentDates.updated_at,
          total_assigned: totalAssigned,
          total_returned: totalReturned,
          remaining: totalAssigned - totalReturned,
          assigned_items: assignedItems,
          returned_items: returnedItems
        });
      }
    }

    res.json({
      success: true,
      assignments: allAssignments
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false });
  }
});




// app.post("/api/item-ledger/generate", async (req, res) => {
//   try {

//     await pool.query("TRUNCATE item_ledger");

//     // Assign entries
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT 
//         item_id,
//         -qty,
//         0,
//         created_at
//       FROM history_logs
//       WHERE action = 'assigned'
//     `);

//     // Return entries
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT 
//         item_id,
//         qty,
//         0,
//         created_at
//       FROM history_logs
//       WHERE action = 'returned'
//     `);

//     // Remaining running total
//     await pool.query(`
//       UPDATE item_ledger il
//       SET remaining_qty = sub.running_total + COALESCE(opening.opening_qty,0)
//       FROM (
//         SELECT 
//           id,
//           item_id,
//           SUM(qty) OVER (PARTITION BY item_id ORDER BY date, id) AS running_total
//         FROM item_ledger
//       ) sub
//        LEFT JOIN (
//   SELECT item_id, quantity AS opening_qty
//   FROM stock
// ) opening ON opening.item_id = sub.item_id
//       WHERE il.id = sub.id
//     `);

//     res.json({ success: true, message: "Ledger Generated" });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   }
// });

// app.post("/api/item-ledger/generate", async (req, res) => {
//   try {

//     await pool.query("TRUNCATE item_ledger");

//     // Assign entries
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT 
//         item_id,
//         -qty,
//         0,
//         created_at
//       FROM history_logs
//       WHERE action = 'assigned'
//     `);

//     // Return entries
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT 
//         item_id,
//         qty,
//         0,
//         created_at
//       FROM history_logs
//       WHERE action = 'returned'
//     `);

//     // 🔥 Remaining = current stock
//     await pool.query(`
//       UPDATE item_ledger il
//       SET remaining_qty = s.quantity
//       FROM stock s
//       WHERE il.item_id = s.item_id
//     `);

//     res.json({ success: true, message: "Ledger Generated" });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   }
// });


// app.post("/api/item-ledger/generate", async (req, res) => {
//   try {

//     await pool.query("TRUNCATE item_ledger");

//     // Assign
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT item_id, -qty, 0, created_at
//       FROM history_logs
//       WHERE action = 'assigned'
//     `);

//     // Return
//     await pool.query(`
//       INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//       SELECT item_id, qty, 0, created_at
//       FROM history_logs
//       WHERE action = 'returned'
//     `);

//     // Remaining reverse running
//     await pool.query(`
//       WITH calc AS (
//         SELECT 
//           il.id,
//           il.item_id,
//           s.quantity -
//           COALESCE(
//             SUM(il.qty) OVER (
//               PARTITION BY il.item_id
//               ORDER BY il.date DESC, il.id DESC
//               ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
//             ), 0
//           ) AS remaining
//         FROM item_ledger il
//         JOIN stock s ON s.item_id = il.item_id
//       )
//       UPDATE item_ledger il
//       SET remaining_qty = calc.remaining
//       FROM calc
//       WHERE il.id = calc.id
//     `);

//     res.json({ success: true });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   }
// });



app.post("/api/item-ledger/generate", async (req, res) => {
  try {

    await pool.query("TRUNCATE item_ledger");

    // Assign
    await pool.query(`
      INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
      SELECT hl.item_id, -hl.qty, 0, hl.created_at
      FROM history_logs hl
      JOIN item_master im ON im.id = hl.item_id
      WHERE hl.action = 'assigned'
    `);

    // Return
    await pool.query(`
      INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
      SELECT hl.item_id, hl.qty, 0, hl.created_at
      FROM history_logs hl
      JOIN item_master im ON im.id = hl.item_id
      WHERE hl.action = 'returned'
    `);

    // Remaining reverse running
    await pool.query(`
      WITH calc AS (
        SELECT 
          il.id,
          il.item_id,
          s.quantity -
          COALESCE(
            SUM(il.qty) OVER (
              PARTITION BY il.item_id
              ORDER BY il.date DESC, il.id DESC
              ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
            ), 0
          ) AS remaining
        FROM item_ledger il
        JOIN stock s ON s.item_id = il.item_id
      )
      UPDATE item_ledger il
      SET remaining_qty = calc.remaining
      FROM calc
      WHERE il.id = calc.id
    `);

    res.json({ success: true });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});


app.get("/api/item-ledger", async (req, res) => {
  try {
    const { item_id } = req.query;

    let query = `
      SELECT 
        il.id,
        il.item_id,
        im.item_name,
        il.qty,
        il.remaining_qty,
        il.date
      FROM item_ledger il
      JOIN item_master im ON im.id = il.item_id
    `;

    if (item_id) {
      query += ` WHERE il.item_id = $1 ORDER BY il.date ASC, il.id ASC`;
      const result = await pool.query(query, [item_id]);
      return res.json(result.rows);
    }

    query += ` ORDER BY il.item_id ASC, il.date ASC, il.id ASC`;

    const result = await pool.query(query);
    res.json(result.rows);

  } catch (err) {
    console.error("GET Ledger Error:", err);
    res.status(500).json({ error: err.message });
  }
});



// app.post("/api/production-report", async (req, res) => {
//   const client = await pool.connect();

//   try {
//     const { assignment_no, item_id, qty, entry_type } = req.body;

//     await client.query("BEGIN");

//     // 1. Item details
//     const itemResult = await client.query(
//       "SELECT item_name, location FROM item_master WHERE id = $1",
//       [item_id]
//     );

//     if (itemResult.rows.length === 0) {
//       await client.query("ROLLBACK");
//       return res.status(404).json({ message: "Item not found" });
//     }

//     const { item_name, location } = itemResult.rows[0];

//     // 2. User from assignment
//     const userResult = await client.query(
//       `SELECT h.user_id, u.name as user_name
//        FROM history_logs h
//        JOIN registeredusers u ON u.id = h.user_id
//        WHERE h.assignment_id = $1
//        LIMIT 1`,
//       [assignment_no]
//     );

//     if (userResult.rows.length === 0) {
//       await client.query("ROLLBACK");
//       return res.status(404).json({ message: "User not found for assignment" });
//     }

//     const { user_id, user_name } = userResult.rows[0];

//     // 3. Stock
//     const stockResult = await client.query(
//       "SELECT quantity FROM stock WHERE item_id = $1",
//       [item_id]
//     );

//     let currentStock = stockResult.rows[0].quantity;
//     let openingStock = currentStock;
//     let remainingQty = currentStock;

//     // 4. Stock update logic
//     if (entry_type === "ISSUED") {
//       remainingQty = currentStock - qty;

//       await client.query(
//         "UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2",
//         [qty, item_id]
//       );
//     } 
//     else if (entry_type === "PRODUCED") {
//       remainingQty = currentStock + qty;

//       await client.query(
//         "UPDATE stock SET quantity = quantity + $1 WHERE item_id = $2",
//         [qty, item_id]
//       );
//     } 
//     else {
//       await client.query("ROLLBACK");
//       return res.status(400).json({ message: "Invalid entry type" });
//     }

//     // 5. Item Ledger Entry
//     await client.query(
//       `INSERT INTO item_ledger (item_id, qty, remaining_qty, date)
//        VALUES ($1, $2, $3, NOW())`,
//       [item_id, entry_type === "ISSUED" ? -qty : qty, remainingQty]
//     );

//     // 6. Production Report Insert
//     await client.query(
//       `INSERT INTO production_report
//       (assignment_no, item_id, item_name, location, user_id, user_name,
//        opening_stock, entry_type, qty, remaining_qty, entry_date)
//        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())`,
//       [
//         assignment_no,
//         item_id,
//         item_name,
//         location,
//         user_id,
//         user_name,
//         openingStock,
//         entry_type,
//         qty,
//         remainingQty
//       ]
//     );

//     await client.query("COMMIT");

//     res.json({
//       success: true,
//       message: "Production report entry added",
//       remaining_stock: remainingQty
//     });

//   } catch (err) {
//     await client.query("ROLLBACK");
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   } finally {
//     client.release();
//   }
// });
// app.post("/api/production-report", async (req, res) => {
//   try {
//     const {
//       assignment_no,
//       item_id,
//       user_id,
//       entry_type,
//       qty
//     } = req.body;

//     // 1. Get item + stock
//     const itemResult = await pool.query(`
//       SELECT 
//         im.item_name,
//         COALESCE(lm.location_name, 'No Location') AS location,
//         s.quantity
//       FROM stock s
//       JOIN item_master im ON im.id = s.item_id
//       LEFT JOIN location_master lm ON lm.id = s.location_id
//       WHERE s.item_id = $1
//     `, [item_id]);

//     if (itemResult.rows.length === 0) {
//       return res.status(400).json({ message: "Stock not found" });
//     }

//     const item_name = itemResult.rows[0].item_name;
//     const location = itemResult.rows[0].location;
//     const opening_stock = itemResult.rows[0].quantity;

//     // 2. Calculate remaining
//     let remaining_qty = opening_stock;

//     if (entry_type === "ISSUED") {
//       remaining_qty = opening_stock - qty;
//     } else if (entry_type === "PRODUCED") {
//       remaining_qty = opening_stock + qty;
//     }

//     // 3. Insert report
//     await pool.query(`
//       INSERT INTO production_report
//       (assignment_no, item_id, item_name, location, user_id,
//        opening_stock, entry_type, qty, remaining_qty, entry_date)
//       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
//     `, [
//       assignment_no,
//       item_id,
//       item_name,
//       location,
//       user_id,
//       opening_stock,
//       entry_type,
//       qty,
//       remaining_qty
//     ]);

//     // 4. Update stock
//     await pool.query(`
//       UPDATE stock
//       SET quantity = $1
//       WHERE item_id = $2
//     `, [remaining_qty, item_id]);

//     res.json({ success: true, message: "Production entry added" });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   }
// });







// app.post("/api/production-report", async (req, res) => {
//   const client = await pool.connect();

//   try {
//     const {
//       assignment_no,
//       item_id,
//       user_id,
//       entry_type,
//       qty
//     } = req.body;

//     await client.query("BEGIN");

//     // 1. Get stock + location
//     const stockResult = await client.query(`
//       SELECT s.quantity, lm.location_name
//       FROM stock s
//       LEFT JOIN location_master lm ON lm.id = s.location_id
//       WHERE s.item_id = $1
//     `, [item_id]);

//     if (stockResult.rows.length === 0) {
//       throw new Error("Stock not found");
//     }

//     const opening_stock = stockResult.rows[0].quantity;
//     const location = stockResult.rows[0].location_name || "No Location";

//     // 2. Get item name
//     const itemResult = await client.query(`
//       SELECT item_name FROM item_master
//       WHERE id = $1
//     `, [item_id]);

//     const item_name = itemResult.rows[0].item_name;

//     // 3. Get user name
//     const userResult = await client.query(`
//       SELECT name FROM registeredusers
//       WHERE id = $1
//     `, [user_id]);

//     const user_name = userResult.rows[0].name;

//     // 4. Calculate remaining stock
//     let remaining_qty = opening_stock;
//     let final_qty = qty;

//     if (entry_type === "ISSUED") {
//       if (qty > opening_stock) {
//         throw new Error("Not enough stock");
//       }
//       remaining_qty = opening_stock - qty;
//       final_qty = -qty; // minus entry
//     } 
//     else if (entry_type === "PRODUCED") {
//       remaining_qty = opening_stock + qty;
//       final_qty = qty; // plus entry
//     }

//     // 5. Insert production report
//     await client.query(`
//       INSERT INTO production_report
//       (assignment_no, item_id, item_name, location, user_name,
//        opening_stock, entry_type, qty, remaining_qty, entry_date)
//       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
//     `, [
//       assignment_no,
//       item_id,
//       item_name,
//       location,
//       user_name,
//       opening_stock,
//       entry_type,
//       final_qty,
//       remaining_qty
//     ]);

//     // 6. Update stock
//     await client.query(`
//       UPDATE stock
//       SET quantity = $1
//       WHERE item_id = $2
//     `, [remaining_qty, item_id]);

//     await client.query("COMMIT");

//     res.json({
//       success: true,
//       message: "Production entry added successfully"
//     });

//   } catch (err) {
//     await client.query("ROLLBACK");
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   } finally {
//     client.release();
//   }
// });

app.post("/api/production-report", async (req, res) => {
  const client = await pool.connect();

  try {
    const {
      assignment_no,
      item_id,
      user_id,
      entry_type,
      qty
    } = req.body;

    await client.query("BEGIN");

    // 1. Get item name
    const itemResult = await client.query(`
      SELECT item_name 
      FROM item_master
      WHERE id = $1
    `, [item_id]);

    const item_name = itemResult.rows[0].item_name;

    // 2. Get user name + user location
    const userResult = await client.query(`
      SELECT 
        ru.name,
        lm.location_name
      FROM registeredusers ru
      LEFT JOIN location_master lm 
        ON lm.id = ru.location_id
      WHERE ru.id = $1
    `, [user_id]);

    const user_name = userResult.rows[0].name;
    const location = userResult.rows[0].location_name;

    // 3. Get stock quantity
    const stockResult = await client.query(`
      SELECT quantity
      FROM stock
      WHERE item_id = $1
    `, [item_id]);

    const opening_stock = stockResult.rows[0].quantity;

    // 4. Calculate stock
    let remaining_qty = opening_stock;
    let final_qty = qty;

    if (entry_type === "ISSUED") {
      if (qty > opening_stock) {
        throw new Error("Not enough stock");
      }
      remaining_qty = opening_stock - qty;
      final_qty = -qty;
    } 
    else if (entry_type === "PRODUCED") {
      remaining_qty = opening_stock + qty;
      final_qty = qty;
    }

    // 5. Insert production report
    await client.query(`
      INSERT INTO production_report
      (assignment_no, item_id, item_name, user_name, location,
       opening_stock, entry_type, qty, remaining_qty, entry_date)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
    `, [
      assignment_no,
      item_id,
      item_name,
      user_name,
      location,
      opening_stock,
      entry_type,
      final_qty,
      remaining_qty
    ]);

    // 6. Update stock
    await client.query(`
      UPDATE stock
      SET quantity = $1
      WHERE item_id = $2
    `, [remaining_qty, item_id]);

    await client.query("COMMIT");

    res.json({
      success: true,
      message: "Production entry added successfully"
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// app.get("/api/production-report", async (req, res) => {
//   try {
//     const result = await pool.query(`
//       SELECT 
//         id,
//         assignment_no,
//         item_id,
//         item_name,
//         user_name,
//         location,
//         opening_stock,
//         entry_type,
//         qty,
//         remaining_qty,
//         entry_date
//       FROM production_report
//       ORDER BY entry_date DESC
//     `);

//     res.json(result.rows);

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ error: err.message });
//   }
// });


app.get("/api/production-report", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        id,
        assignment_no,
        item_id,
        item_name,
        user_name,
        location,
        opening_stock,
        entry_type,
        qty,
        remaining_qty,
        entry_date
      FROM production_report
      ORDER BY entry_date DESC
    `);

    res.json(result.rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});