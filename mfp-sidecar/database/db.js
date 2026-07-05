const path = require('path');
const { config } = require('../config');

const knex = require('knex')({
  client: 'sqlite3',
  useNullAsDefault: true,
  connection: {
    filename: path.join(config.databaseFolderDir, 'db.sqlite3')
  },
  pool: {
    afterCreate: (conn, done) => {
      conn.run('PRAGMA foreign_keys = ON;', (err) => {
        if (err) done(err, conn);
        else conn.run(`PRAGMA busy_timeout = ${config.dbBusyTimeout || 1000};`, (busyErr) => done(busyErr, conn));
      });
    }
  }
});

module.exports = { knex };