// Startet den Server mit HTTPS — plattformunabhängig.
//
// `RR_HTTPS=1 node server.js` funktioniert in der PowerShell nicht, und eine
// Abhängigkeit wie cross-env nur fürs Setzen einer Variablen wäre übertrieben.
// Also ein Dreizeiler, der sie setzt und den Server lädt.

process.env.RR_HTTPS = '1';
await import('../server.js');
