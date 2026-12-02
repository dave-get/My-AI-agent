dotenv.config();

import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import type { Request, Response } from "express";
import { agent } from "./agent.js";
import { HumanMessage } from "@langchain/core/messages";
import type { AgentResponse } from "./lib/types/response.js";
import { ErrorCodes } from "./lib/types/response.js";
import {
  categorizeResponse,
  determineConfidence,
} from "./promises/clear-response.js";
import { createCardHtml, createStyledHtml } from "./lib/html-generator.js";
const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Helper function to determine if response should include HTML
function shouldIncludeHtml(query: string, message: string): boolean {
  const htmlKeywords = ['style', 'format', 'color', 'highlight', 'bold', 'italic', 'html', 'markup'];
  const queryLower = query.toLowerCase();
  const messageLower = message.toLowerCase();
  
  return htmlKeywords.some(keyword => 
    queryLower.includes(keyword) || messageLower.includes(keyword)
  );
}

// Helper function to generate HTML content based on response type
function generateHtmlContent(message: string, toolUsed?: string, structuredData?: any): string {
  if (toolUsed === 'about_me' && structuredData) {
    // Create a card-style layout for structured data
    return createCardHtml(
      `About Me - ${structuredData.category}`,
      message,
      structuredData.category
    );
  }
  
  // Default styled message
  return createStyledHtml(message, {
    backgroundColor: '#f8f9fa',
    padding: '16px',
    borderRadius: '8px',
    border: '1px solid #e9ecef',
  });
}

app.post("/agent", async (req: Request, res: Response) => {
  try {
    const query = req.body.message;

    if (!query || typeof query !== "string") {
      const errorResponse: AgentResponse = {
        success: false,
        data: {
          message: "Please provide a valid message.",
          metadata: {
            timestamp: new Date().toISOString(),
            query: query || "",
            responseType: "error",
          },
        },
        error: {
          message: "Invalid input: message is required",
          code: ErrorCodes.INVALID_INPUT,
        },
      };
      return res.status(400).json(errorResponse);
    }

    const result = await agent.invoke({
      messages: [new HumanMessage(query)],
    });

    const last = result.messages[result.messages.length - 1];
    const message = last?.text ?? "";
    const toolUsed = result.tool?.name;

    // Determine response type
    const structuredData = categorizeResponse(message, toolUsed);
    const includeHtml = shouldIncludeHtml(query, message);
    const responseType: AgentResponse["data"]["metadata"]["responseType"] =
      message.length > 0
        ? (includeHtml ? "html" : (toolUsed ? "structured" : "text"))
        : "error";

    // Generate HTML content if needed
    const htmlContent = generateHtmlContent(message, toolUsed, structuredData)
      

    // Create structured response
    const response: AgentResponse = {
      success: true,
      data: {
        message,
        htmlContent,
        toolUsed,
        metadata: {
          timestamp: new Date().toISOString(),
          query,
          responseType,
          confidence: determineConfidence(message, toolUsed),
        },
        structuredData:
          responseType === "structured" || responseType === "html"
            ? structuredData
            : undefined,
      },
    };

    res.json(response);
  } catch (err) {
    const errorResponse: AgentResponse = {
      success: false,
      data: {
        message:
          "I apologize, but I encountered an error processing your request.",
        metadata: {
          timestamp: new Date().toISOString(),
          query: req.body.message || "",
          responseType: "error",
        },
      },
      error: {
        message: (err as Error).message,
        code: ErrorCodes.INTERNAL_ERROR,
      },
    };
    res.status(500).json(errorResponse);
  }
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});

export default app;
