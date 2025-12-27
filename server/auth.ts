// import passport from "passport";
// import { Strategy as LocalStrategy } from "passport-local";
// import { Express } from "express";
// import session from "express-session";
// import { scrypt, randomBytes, timingSafeEqual } from "crypto";
// import { promisify } from "util";
// import { storage } from "./storage";
// import { User as SelectUser } from "@shared/schema";

// declare global {
//   namespace Express {
//     interface User extends SelectUser {}
//   }
// }

// const scryptAsync = promisify(scrypt);

// async function hashPassword(password: string) {
//   const salt = randomBytes(16).toString("hex");
//   const buf = (await scryptAsync(password, salt, 64)) as Buffer;
//   return `${buf.toString("hex")}.${salt}`;
// }

// async function comparePasswords(supplied: string, stored: string) {
//   const [hashed, salt] = stored.split(".");
//   const hashedBuf = Buffer.from(hashed, "hex");
//   const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
//   return timingSafeEqual(hashedBuf, suppliedBuf);
// }

// export function setupAuth(app: Express) {
//   const sessionSettings: session.SessionOptions = {
//     secret: process.env.SESSION_SECRET || "your-super-secret-key-change-this-in-production",
//     resave: true,
//     saveUninitialized: true,
//     store: storage.sessionStore,
//     cookie: {
//       secure: false,
//       httpOnly: false,
//       maxAge: 24 * 60 * 60 * 1000,
//       sameSite: 'lax'
//     },
//     name: 'connect.sid'
//   };

//   app.use(session(sessionSettings));
//   app.use(passport.initialize());
//   app.use(passport.session());

//   passport.use(
//     new LocalStrategy(async (username, password, done) => {
//       const user = await storage.getUserByUsername(username);
//       if (!user || !(await comparePasswords(password, user.password))) {
//         return done(null, false);
//       } else {
//         return done(null, user);
//       }
//     }),
//   );

//   passport.serializeUser((user, done) => {
//     console.log('Serializing user:', user.id);
//     done(null, user.id);
//   });
//   passport.deserializeUser(async (id: string, done) => {
//     try {
//       console.log('Deserializing user ID:', id, typeof id);
//       const user = await storage.getUser(id);
//       console.log('Found user:', user ? user.email : 'no');
//       if (!user) {
//         console.log('User not found during deserialization');
//         return done(null, false);
//       }
//       done(null, user);
//     } catch (error) {
//       console.error('Deserialization error:', error);
//       done(null, false);
//     }
//   });

//   app.post("/api/register", async (req, res, next) => {
//     try {
//       const { email, username, password } = req.body;
      
//       const existingUser = await storage.getUserByEmail(email);
//       if (existingUser) {
//         return res.status(400).send("Email already exists");
//       }

//       const user = await storage.createUser({
//         email,
//         username: username || email,
//         password: await hashPassword(password),
//       });

//       req.login(user, (err) => {
//         if (err) {
//           console.error("Login after registration failed:", err);
//           return next(err);
//         }
//         console.log("Registration successful, session established");
//         res.status(201).json(user);
//       });
//     } catch (error) {
//       console.error("Registration error:", error);
//       res.status(500).send("Internal server error");
//     }
//   });

//   app.post("/api/login", passport.authenticate("local"), (req, res) => {
//     console.log("Login successful, session established for user:", req.user?.id);
//     res.status(200).json(req.user);
//   });

//   app.post("/api/logout", (req, res, next) => {
//     req.logout((err) => {
//       if (err) return next(err);
//       res.sendStatus(200);
//     });
//   });

//   app.get("/api/user", (req, res) => {
//     console.log("User check - authenticated:", req.isAuthenticated());
//     console.log("User check - session:", req.session?.passport);
//     console.log("User check - user:", req.user?.id);
    
//     if (!req.isAuthenticated()) return res.sendStatus(401);
//     res.json(req.user);
//   });
// }

import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import type { Express, Request, Response, NextFunction } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { User as SelectUser } from "@shared/schema";

/* ===================== GLOBAL USER TYPE ===================== */
declare global {
  namespace Express {
    interface User extends SelectUser {}
  }
}

/* ===================== PASSWORD UTILS ===================== */

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(
  supplied: string,
  stored: string
): Promise<boolean> {
  const [hashed, salt] = stored.split(".");
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

/* ===================== AUTH SETUP ===================== */

export function setupAuth(app: Express) {
  app.set("trust proxy", 1);

  app.use(
    session({
      name: "connect.sid",
      secret: process.env.SESSION_SECRET || "dev-secret",
      resave: false,
      saveUninitialized: false,
      store: storage.sessionStore,
      cookie: {
        httpOnly: true,
        secure: false, // must be false for localhost
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000,
      },
    })
  );

  app.use(passport.initialize());
  app.use(passport.session());

  /* ===================== LOCAL STRATEGY ===================== */

  passport.use(
    new LocalStrategy(
      { usernameField: "email" },
      async (email, password, done) => {
        try {
          const user = await storage.getUserByEmail(email);
          if (!user) return done(null, false);

          const valid = await comparePasswords(password, user.password);
          if (!valid) return done(null, false);

          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );

  /* ===================== SESSION ===================== */

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser(async (id: string, done) => {
    try {
      const user = await storage.getUser(id);
      if (!user) return done(null, false);
      done(null, user);
    } catch (err) {
      done(err);
    }
  });

  /* ===================== ROUTES ===================== */

  // REGISTER
  app.post("/api/register", async (req, res) => {
    const { email, username, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Missing fields" });
    }

    const existing = await storage.getUserByEmail(email);
    if (existing) {
      return res.status(400).json({ message: "Email already exists" });
    }

    const user = await storage.createUser({
      email,
      username: username || email,
      password: await hashPassword(password),
    });

    req.login(user, (err) => {
      if (err) {
        return res.status(500).json({ message: "Auto login failed" });
      }
      res.status(201).json(user);
    });
  });

  // LOGIN
  app.post("/api/login", (req: Request, res: Response, next: NextFunction) => {
  passport.authenticate(
    "local",
    (
      err: Error | null,
      user: Express.User | false,
      _info?: unknown
    ) => {
      if (err) return next(err);
      if (!user) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      req.login(user, (loginErr: Error | null) => {
        if (loginErr) return next(loginErr);
        return res.json(user);
      });
    }
  )(req, res, next);
});


  // LOGOUT
  app.post("/api/logout", (req, res) => {
    req.logout(() => {
      req.session.destroy(() => {
        res.sendStatus(200);
      });
    });
  });

  // CURRENT USER
  app.get("/api/user", (req, res) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.sendStatus(401);
    }
    res.json(req.user);
  });
}

/* ===================== AUTH GUARD ===================== */

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}
