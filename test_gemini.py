import asyncio
import os
from google import genai
from google.genai import types
from dotenv import load_dotenv

async def main():
    load_dotenv()
    gemini_api_key = os.environ.get("GEMINI_API_KEY")
    if not gemini_api_key:
        print("NO API KEY")
        return
        
    client = genai.Client(api_key=gemini_api_key)
    
    def analyze_report(report_text: str):
        print(f"TOOL CALLED: {report_text}")
        
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
    )
    model = "models/gemini-3.5-live-translate-preview"
    
    print("Connecting...")
    try:
        async with client.aio.live.connect(model=model, config=config) as session:
            print("Connected!")
            await session.send_client_content(
                turns={"role": "user", "parts": [{"text": "There is a massive flood here in Lahore! Please analyze this."}]},
                turn_complete=True,
            )
            
            async for response in session.receive():
                if hasattr(response, "server_content") and response.server_content:
                    sc = response.server_content
                    if hasattr(sc, "model_turn") and sc.model_turn:
                        for part in sc.model_turn.parts:
                            if hasattr(part, "executable_code") and part.executable_code:
                                pass
                            elif hasattr(part, "function_call") and part.function_call:
                                print(f"FUNCTION CALL: {part.function_call}")
                            elif hasattr(part, "inline_data") and part.inline_data:
                                print(f"AUDIO PART: {len(part.inline_data.data)} bytes")

    except Exception as e:
        print(f"ERROR: {e}")

if __name__ == "__main__":
    asyncio.run(main())
