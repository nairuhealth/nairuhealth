import { category as accessControl } from "./accessControl.js";
import { category as misconfiguration } from "./misconfiguration.js";
import { category as supplyChain } from "./supplyChain.js";
import { category as crypto } from "./crypto.js";
import { category as injection } from "./injection.js";
import { category as insecureDesign } from "./insecureDesign.js";
import { category as authentication } from "./authentication.js";
import { category as integrity } from "./integrity.js";
import { category as logging } from "./logging.js";
import { category as exceptions } from "./exceptions.js";

export const REVIEW_CATEGORIES = [
  accessControl,
  misconfiguration,
  supplyChain,
  crypto,
  injection,
  insecureDesign,
  authentication,
  integrity,
  logging,
  exceptions,
];
