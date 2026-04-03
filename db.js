const {Pool} = require("pg");
//Pool ->manages multiple database connection efficiently

//Create a connection pool ( a set of reusable DB connections)
const pool = new Pool({
    user:"postgres",   //your PostgreSQL username
    host:"localhost",  //host(if local)
    database: "Authentication", //your database name
    password:"postgres", //your PostgreSQL password
    port:5432, //default PostgreSQL port
    
});

module.exports = pool;  //makes this connection available in other files (like your node.js or routes files).