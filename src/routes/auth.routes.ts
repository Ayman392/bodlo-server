import express, { Router } from "express";
import { getMe, login, logout, register } from "../controllers/auth.controller.js";
import { requireAuth } from "../middlewares/auth.js";

const router = Router();

// Parse JSON scoped to custom JWT auth routes so BetterAuth's catch-all keeps its raw stream intact
router.use(express.json({ limit: "1mb" }));

router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);
router.get("/me", requireAuth, getMe);

export const authRoutes = router;
