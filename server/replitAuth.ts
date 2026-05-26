import { Request, Response, NextFunction } from "express";

export function setupAuth(app: any) {
  app.use((req: Request & { isAuthenticated?: () => boolean, user?: any }, res: Response, next: NextFunction) => {
    // If running outside Replit or without proper auth headers, mock auth for development
    if (process.env.NODE_ENV !== "production" && !req.headers["x-replit-user-id"]) {
      req.isAuthenticated = () => true;
      req.user = { claims: { sub: "local-user-id" }, expires_at: Date.now() + 86400000 };
    }
    next();
  });
}

// Simple middleware to check if user is authenticated
export function isAuthenticated(req: Request & { isAuthenticated?: () => boolean }, res: Response, next: NextFunction) {
  // Check for Replit injected auth (if still on Replit)
  if (req.isAuthenticated && req.isAuthenticated()) {
    return next();
  }
  
  // Check for MVP LocalStorage auth header (x-user-id)
  if (req.headers['x-user-id']) {
      return next();
  }

  // Check for Firebase Authorization header
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      return next();
  }
  
  // For local development fallback
  if (process.env.NODE_ENV !== "production" || req.headers['x-local-dev-user']) {
      return next();
  }

  res.status(401).send("Not authenticated");
}
