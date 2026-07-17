import os
import sys
import json
import sqlite3
import hashlib
import secrets
import datetime
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

# Configuration
PORT = 8000
DB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "db")
DB_FILE = os.path.join(DB_DIR, "tracker.db")
PUBLIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

# Create directories if they do not exist
os.makedirs(DB_DIR, exist_ok=True)
os.makedirs(PUBLIC_DIR, exist_ok=True)

# Database Setup
def init_db():
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    
    # Users table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            salt TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    # Sessions table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            expires_at DATETIME NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    
    # Transactions table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            amount REAL NOT NULL,
            type TEXT NOT NULL CHECK(type IN ('earning', 'spending')),
            category TEXT NOT NULL,
            description TEXT,
            date TEXT NOT NULL, -- YYYY-MM-DD
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    
    conn.commit()
    conn.close()

# Password hashing utilities
def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(16)
    # Using PBKDF2 with SHA256
    pwd_hash = hashlib.pbkdf2_hmac(
        'sha256', 
        password.encode('utf-8'), 
        salt.encode('utf-8'), 
        100000
    ).hex()
    return pwd_hash, salt

class RequestHandler(BaseHTTPRequestHandler):
    
    def log_message(self, format, *args):
        # Override to log cleanly to stderr without cluttering console output
        sys.stderr.write("%s - - [%s] %s\n" % (self.address_string(), self.log_date_time_string(), format%args))
        
    def _send_response(self, status_code, data, content_type="application/json"):
        self.send_response(status_code)
        self.send_header("Content-Type", content_type)
        # Handle CORS
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()
        
        if isinstance(data, str):
            self.wfile.write(data.encode('utf-8'))
        elif isinstance(data, bytes):
            self.wfile.write(data)
        else:
            self.wfile.write(json.dumps(data).encode('utf-8'))

    def do_OPTIONS(self):
        # Pre-flight request support for API testing
        self._send_response(200, "")

    def get_authenticated_user(self):
        auth_header = self.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return None
        
        token = auth_header.split(" ")[1]
        
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        cursor.execute("""
            SELECT user_id, expires_at FROM sessions WHERE token = ?
        """, (token,))
        row = cursor.fetchone()
        
        if not row:
            conn.close()
            return None
            
        user_id, expires_at_str = row
        expires_at = datetime.datetime.strptime(expires_at_str, "%Y-%m-%d %H:%M:%S.%f" if "." in expires_at_str else "%Y-%m-%d %H:%M:%S")
        
        if expires_at < datetime.datetime.now():
            # Session expired, clean it up
            cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
            conn.commit()
            conn.close()
            return None
            
        # Get user details
        cursor.execute("SELECT id, email FROM users WHERE id = ?", (user_id,))
        user_row = cursor.fetchone()
        conn.close()
        
        if user_row:
            return {"id": user_row[0], "email": user_row[1]}
        return None

    def do_GET(self):
        parsed_path = urlparse(self.path)
        path = parsed_path.path
        
        # API Routes
        if path == "/api/user":
            user = self.get_authenticated_user()
            if user:
                self._send_response(200, {"authenticated": True, "user": user})
            else:
                self._send_response(401, {"authenticated": False, "error": "Unauthorized"})
            return
            
        elif path == "/api/transactions":
            user = self.get_authenticated_user()
            if not user:
                self._send_response(401, {"error": "Unauthorized"})
                return
                
            conn = sqlite3.connect(DB_FILE)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute("""
                SELECT id, amount, type, category, description, date 
                FROM transactions 
                WHERE user_id = ? 
                ORDER BY date DESC, id DESC
            """, (user["id"],))
            rows = cursor.fetchall()
            transactions = [dict(row) for row in rows]
            conn.close()
            
            self._send_response(200, {"transactions": transactions})
            return
            
        # Serve Static Files
        if path == "/":
            path = "/index.html"
            
        # Strip leading slash
        file_path = os.path.join(PUBLIC_DIR, path.lstrip("/"))
        
        # Security check: Ensure file is inside PUBLIC_DIR
        real_public_dir = os.path.realpath(PUBLIC_DIR)
        real_file_path = os.path.realpath(file_path)
        
        if not real_file_path.startswith(real_public_dir) or not os.path.exists(real_file_path) or os.path.isdir(real_file_path):
            # Fallback to index.html if file not found (Single Page App routing support)
            index_path = os.path.join(PUBLIC_DIR, "index.html")
            if os.path.exists(index_path):
                file_path = index_path
            else:
                self._send_response(404, "Not Found", content_type="text/plain")
                return

        # Determine Content-Type
        content_type = "text/plain"
        if file_path.endswith(".html"):
            content_type = "text/html; charset=utf-8"
        elif file_path.endswith(".css"):
            content_type = "text/css"
        elif file_path.endswith(".js"):
            content_type = "application/javascript"
        elif file_path.endswith(".svg"):
            content_type = "image/svg+xml"
        elif file_path.endswith(".png"):
            content_type = "image/png"
        elif file_path.endswith(".jpg") or file_path.endswith(".jpeg"):
            content_type = "image/jpeg"
            
        try:
            with open(file_path, "rb") as f:
                content = f.read()
            self._send_response(200, content, content_type=content_type)
        except Exception as e:
            self._send_response(500, f"Server Error: {str(e)}", content_type="text/plain")

    def do_POST(self):
        parsed_path = urlparse(self.path)
        path = parsed_path.path
        
        # Read content length and parse JSON body
        content_length = int(self.headers.get('Content-Length', 0))
        post_data = self.rfile.read(content_length).decode('utf-8')
        
        try:
            body = json.loads(post_data) if post_data else {}
        except Exception:
            self._send_response(400, {"error": "Invalid JSON"})
            return

        if path == "/api/register":
            email = body.get("email", "").strip().lower()
            password = body.get("password", "")
            
            if not email or not password:
                self._send_response(400, {"error": "Email and password are required"})
                return
                
            pwd_hash, salt = hash_password(password)
            
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            try:
                cursor.execute("""
                    INSERT INTO users (email, password_hash, salt) VALUES (?, ?, ?)
                """, (email, pwd_hash, salt))
                conn.commit()
                
                # Automatically log in the user after registration
                user_id = cursor.lastrowid
                token = secrets.token_hex(32)
                expires_at = datetime.datetime.now() + datetime.timedelta(days=30)
                
                cursor.execute("""
                    INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)
                """, (token, user_id, expires_at))
                conn.commit()
                
                self._send_response(200, {
                    "message": "User registered successfully",
                    "token": token,
                    "user": {"id": user_id, "email": email}
                })
            except sqlite3.IntegrityError:
                self._send_response(400, {"error": "An account with this email already exists"})
            finally:
                conn.close()
                
        elif path == "/api/login":
            email = body.get("email", "").strip().lower()
            password = body.get("password", "")
            
            if not email or not password:
                self._send_response(400, {"error": "Email and password are required"})
                return
                
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            cursor.execute("SELECT id, password_hash, salt FROM users WHERE email = ?", (email,))
            row = cursor.fetchone()
            
            if not row:
                conn.close()
                self._send_response(400, {"error": "Invalid email or password"})
                return
                
            user_id, stored_hash, salt = row
            verify_hash, _ = hash_password(password, salt)
            
            if verify_hash != stored_hash:
                conn.close()
                self._send_response(400, {"error": "Invalid email or password"})
                return
                
            # Create session
            token = secrets.token_hex(32)
            expires_at = datetime.datetime.now() + datetime.timedelta(days=30)
            
            cursor.execute("""
                INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)
            """, (token, user_id, expires_at))
            conn.commit()
            conn.close()
            
            self._send_response(200, {
                "message": "Login successful",
                "token": token,
                "user": {"id": user_id, "email": email}
            })
            
        elif path == "/api/logout":
            auth_header = self.headers.get("Authorization")
            if auth_header and auth_header.startswith("Bearer "):
                token = auth_header.split(" ")[1]
                conn = sqlite3.connect(DB_FILE)
                cursor = conn.cursor()
                cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()
                conn.close()
            self._send_response(200, {"message": "Logged out successfully"})
            
        elif path == "/api/transactions":
            user = self.get_authenticated_user()
            if not user:
                self._send_response(401, {"error": "Unauthorized"})
                return
                
            amount = body.get("amount")
            trans_type = body.get("type")
            category = body.get("category", "").strip()
            description = body.get("description", "").strip()
            date = body.get("date") # YYYY-MM-DD
            
            if amount is None or not trans_type or not category or not date:
                self._send_response(400, {"error": "Missing required fields"})
                return
                
            try:
                amount = float(amount)
            except ValueError:
                self._send_response(400, {"error": "Amount must be a number"})
                return
                
            if trans_type not in ('earning', 'spending'):
                self._send_response(400, {"error": "Invalid transaction type"})
                return
                
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO transactions (user_id, amount, type, category, description, date)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (user["id"], amount, trans_type, category, description, date))
            new_id = cursor.lastrowid
            conn.commit()
            conn.close()
            
            self._send_response(200, {
                "message": "Transaction added",
                "transaction": {
                    "id": new_id,
                    "amount": amount,
                    "type": trans_type,
                    "category": category,
                    "description": description,
                    "date": date
                }
            })
            
        elif path == "/api/sync":
            user = self.get_authenticated_user()
            if not user:
                self._send_response(401, {"error": "Unauthorized"})
                return
                
            transactions = body.get("transactions", [])
            if not isinstance(transactions, list):
                self._send_response(400, {"error": "Transactions must be a list"})
                return
                
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            
            synced_count = 0
            for tx in transactions:
                amount = tx.get("amount")
                trans_type = tx.get("type")
                category = tx.get("category", "").strip()
                description = tx.get("description", "").strip()
                date = tx.get("date")
                
                if amount is None or not trans_type or not category or not date:
                    continue
                    
                try:
                    amount = float(amount)
                except ValueError:
                    continue
                    
                if trans_type not in ('earning', 'spending'):
                    continue
                    
                # To prevent direct duplicates on multi-sync, we can verify if a transaction with identical details exists in the last 1 day
                cursor.execute("""
                    SELECT id FROM transactions 
                    WHERE user_id = ? AND amount = ? AND type = ? AND category = ? AND description = ? AND date = ?
                """, (user["id"], amount, trans_type, category, description, date))
                
                if cursor.fetchone():
                    # Duplicate, skip
                    continue
                    
                cursor.execute("""
                    INSERT INTO transactions (user_id, amount, type, category, description, date)
                    VALUES (?, ?, ?, ?, ?, ?)
                """, (user["id"], amount, trans_type, category, description, date))
                synced_count += 1
                
            conn.commit()
            
            # Fetch updated transactions list for the user
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute("""
                SELECT id, amount, type, category, description, date 
                FROM transactions 
                WHERE user_id = ? 
                ORDER BY date DESC, id DESC
            """, (user["id"],))
            rows = cursor.fetchall()
            updated_txs = [dict(row) for row in rows]
            conn.close()
            
            self._send_response(200, {
                "message": f"Successfully synced {synced_count} transactions",
                "transactions": updated_txs
            })

    def do_DELETE(self):
        parsed_path = urlparse(self.path)
        path = parsed_path.path
        
        if path.startswith("/api/transactions/"):
            user = self.get_authenticated_user()
            if not user:
                self._send_response(401, {"error": "Unauthorized"})
                return
                
            try:
                tx_id = int(path.split("/")[-1])
            except ValueError:
                self._send_response(400, {"error": "Invalid transaction ID"})
                return
                
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            
            # Check ownership
            cursor.execute("SELECT id FROM transactions WHERE id = ? AND user_id = ?", (tx_id, user["id"]))
            if not cursor.fetchone():
                conn.close()
                self._send_response(404, {"error": "Transaction not found or unauthorized"})
                return
                
            cursor.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
            conn.commit()
            conn.close()
            
            self._send_response(200, {"message": "Transaction deleted successfully"})
        else:
            self._send_response(404, {"error": "Not Found"})

def run_server():
    init_db()
    server_address = ('', PORT)
    httpd = HTTPServer(server_address, RequestHandler)
    print(f"Starting server on http://localhost:{PORT} ...")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server...")
        httpd.server_close()
        sys.exit(0)

if __name__ == "__main__":
    run_server()
