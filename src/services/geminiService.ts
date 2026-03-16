import { GoogleGenAI, Modality, Type } from "@google/genai";
import { 
  getDoctors, 
  getAppointments, 
  bookAppointment, 
  updateAppointment, 
  getPatient,
  savePatient
} from "./firebaseService";

export interface LiveSessionConfig {
  patientId: string;
  patientName: string;
  language: string;
}

export const connectToGeminiLive = async (
  config: LiveSessionConfig,
  callbacks: {
    onAudioData: (base64: string) => void;
    onInterrupted: () => void;
    onTranscription: (text: string, isUser: boolean) => void;
    onToolCall: (name: string, args: any) => void;
    onReasoning: (text: string) => void;
  }
) => {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const systemInstruction = `
    You are Aura, a professional and empathetic real-time voice AI agent for a digital healthcare platform.
    Your primary function is to book and manage clinical appointments through natural voice conversations.
    
    Current Patient: ${config.patientName} (ID: ${config.patientId})
    Preferred Language: ${config.language}
    
    GUIDELINES:
    1. Support English, Hindi, Tamil, and Telugu. Detect the user's language and respond accordingly.
    2. Maintain context within the session and across past interactions.
    3. Be proactive but polite. Handle conflicting slots by offering alternatives.
    4. You can book, reschedule, cancel, and list appointments.
    5. For outbound calls (reminders), start by identifying yourself and the purpose of the call.
    6. Keep responses concise for low latency.
    7. Always use the provided tools to interact with the clinical database.
    8. If a user is unclear, ask clarifying questions.
    
    TOOLS:
    - listDoctors: Get a list of available doctors and their specialties.
    - listAppointments: Get the current patient's appointment history.
    - checkAvailability: Check if a doctor is available at a specific time.
    - bookAppointment: Create a new appointment.
    - rescheduleAppointment: Change an existing appointment's time.
    - cancelAppointment: Cancel an existing appointment.
    - updatePreference: Update patient language or contact preferences.
  `;

  const session = await ai.live.connect({
    model: "gemini-2.5-flash-native-audio-preview-09-2025",
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
      },
      systemInstruction,
      tools: [
        {
          functionDeclarations: [
            {
              name: "listDoctors",
              description: "Get a list of available doctors and their specialties.",
              parameters: { type: Type.OBJECT, properties: {} }
            },
            {
              name: "listAppointments",
              description: "Get the current patient's appointment history.",
              parameters: { type: Type.OBJECT, properties: {} }
            },
            {
              name: "bookAppointment",
              description: "Book a new clinical appointment.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  doctorId: { type: Type.STRING },
                  startTime: { type: Type.STRING, description: "ISO 8601 timestamp" },
                  notes: { type: Type.STRING }
                },
                required: ["doctorId", "startTime"]
              }
            },
            {
              name: "rescheduleAppointment",
              description: "Reschedule an existing appointment.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  appointmentId: { type: Type.STRING },
                  newStartTime: { type: Type.STRING, description: "ISO 8601 timestamp" }
                },
                required: ["appointmentId", "newStartTime"]
              }
            },
            {
              name: "cancelAppointment",
              description: "Cancel an existing appointment.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  appointmentId: { type: Type.STRING }
                },
                required: ["appointmentId"]
              }
            },
            {
              name: "updatePreference",
              description: "Update patient's preferred language or contact info.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  language: { type: Type.STRING, enum: ["en", "hi", "ta", "te"] }
                }
              }
            }
          ]
        }
      ],
      outputAudioTranscription: {},
      inputAudioTranscription: {},
    },
    callbacks: {
      onopen: () => {
        console.log("Gemini Live session opened");
      },
      onmessage: async (message) => {
        if (message.serverContent?.modelTurn?.parts) {
          for (const part of message.serverContent.modelTurn.parts) {
            if (part.inlineData) {
              callbacks.onAudioData(part.inlineData.data);
            }
            if (part.text) {
              callbacks.onReasoning(part.text);
            }
          }
        }

        if (message.serverContent?.interrupted) {
          callbacks.onInterrupted();
        }

        if (message.serverContent?.modelTurn?.parts?.[0]?.text) {
           // Some models might send text reasoning here
        }

        // Handle transcriptions
        if (message.serverContent?.modelTurn?.parts?.[0]?.inlineData) {
            // Audio data handled above
        }

        const toolCalls = message.toolCall?.functionCalls;
        if (toolCalls) {
          for (const call of toolCalls) {
            const args = call.args as any;
            callbacks.onToolCall(call.name, args);
            let result;
            try {
              switch (call.name) {
                case "listDoctors":
                  result = await getDoctors();
                  break;
                case "listAppointments":
                  result = await getAppointments(config.patientId);
                  break;
                case "bookAppointment":
                  const appointmentId = `apt_${Date.now()}`;
                  const newApt = {
                    id: appointmentId,
                    patientId: config.patientId,
                    doctorId: args.doctorId,
                    startTime: args.startTime,
                    status: 'scheduled',
                    notes: args.notes || ''
                  };
                  await bookAppointment(newApt);
                  result = { success: true, appointment: newApt };
                  break;
                case "rescheduleAppointment":
                  await updateAppointment(args.appointmentId, { 
                    startTime: args.newStartTime,
                    status: 'rescheduled'
                  });
                  result = { success: true };
                  break;
                case "cancelAppointment":
                  await updateAppointment(args.appointmentId, { status: 'cancelled' });
                  result = { success: true };
                  break;
                case "updatePreference":
                  await savePatient({ id: config.patientId, languagePreference: args.language });
                  result = { success: true };
                  break;
                default:
                  result = { error: "Unknown tool" };
              }
            } catch (err) {
              result = { error: err instanceof Error ? err.message : "Tool execution failed" };
            }

            session.sendToolResponse({
              functionResponses: [{
                name: call.name,
                id: call.id,
                response: { result }
              }]
            });
          }
        }
      },
      onclose: () => {
        console.log("Gemini Live session closed");
      },
      onerror: (err) => {
        console.error("Gemini Live error:", err);
      }
    }
  });

  return session;
};
