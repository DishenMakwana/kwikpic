"use client";

import type { JSX } from "react";
import { motion } from "framer-motion";
import type { PageTransitionProps } from "@/types/components";

export function PageTransition({
  children,
  className = "",
}: PageTransitionProps): JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
