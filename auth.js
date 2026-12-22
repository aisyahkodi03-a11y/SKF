/* SIMS - auth.js
   Login and logout for SIMS. It is loaded by index.html (to log in) and by dashboard.html
   (so app.js can find out who is logged in). The user stays logged in until the tab is closed
   or Log out is pressed (sessionStorage).
   NOTE: these are demo accounts kept in the browser for a student prototype. A real system
   would check the password on a server and never store passwords in the page. */
var SIMS_AUTH = (function () {
  'use strict';

  var SESSION_KEY = 'sims_user_v1';
  var USERS = [
    { username: 'owner', password: 'owner123', role: 'owner', name: 'Shop Owner' },
    { username: 'staff', password: 'staff123', role: 'staff', name: 'Shop Staff' }
  ];

  // Returns the logged-in user, or null
  function current() {
    try {
      var u = sessionStorage.getItem(SESSION_KEY);
      if (!u) return null;
      for (var i = 0; i < USERS.length; i++) if (USERS[i].username === u) return USERS[i];
    } catch (e) { /* storage blocked */ }
    return null;
  }

  // Returns the user if the username and password are right, otherwise null
  function login(username, password) {
    var u = String(username || '').trim().toLowerCase();
    for (var i = 0; i < USERS.length; i++) {
      if (USERS[i].username === u && USERS[i].password === password) {
        try { sessionStorage.setItem(SESSION_KEY, u); } catch (e) { /* ignore */ }
        return USERS[i];
      }
    }
    return null;
  }

  function logout() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
  }

  // On index.html: connect the form to login()
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('loginForm');
    if (!form) return;
    if (current()) { window.location.replace('dashboard.html'); return; }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = document.getElementById('loginErr');
      var user = login(document.getElementById('lu').value, document.getElementById('lp').value);
      if (user) {
        err.textContent = '';
        window.location.href = 'dashboard.html';
      } else {
        err.textContent = 'Wrong username or password.';
        document.getElementById('lp').value = '';
      }
    });
  });

  return { current: current, login: login, logout: logout };
})();
