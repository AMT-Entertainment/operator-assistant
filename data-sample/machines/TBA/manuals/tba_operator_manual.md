# Mexpol TBA Operator Quick Reference Manual

## 1. Machine Overview
The **Mexpol TBA** line performs thermoforming, product feeding, lidding foil sealing, and die-cutting.
- Maximum mechanical speed: **65 strokes/min** (minimum 10 strokes/min).
- Maximum forming area: **320 x 240 mm**.
- Standard web width: **160 mm – 340 mm**.

## 2. Standard Startup Temperature & Pressure Targets
- **PVC / PVDC (0.25 mm)**: Forming plate `138 °C`, Sealing roller `178 °C`, Sealing pressure `4.5 bar`.
- **PET / A-PET (0.30 mm)**: Forming plate `152 °C`, Sealing roller `192 °C`, Sealing pressure `5.2 bar`.
- **Alu-Alu Cold Form**: No forming heat (`25 °C` standby), Sealing roller `198 °C`, Sealing pressure `5.8 bar`.

## 3. Troubleshooting Checklist
- **Incomplete blister pockets**: Check forming pressure (`>= 5.5 bar` compressed air supply), verify pre-heating plate within `+/- 3 °C` of recipe setpoint, inspect vacuum bleed valve.
- **Weak lidding seal / peel failure**: Verify sealing roller pressure (`2.5 – 7.0 bar` window), clean Teflon strip, check dwell time (`>= 0.35 s`).
- **Web drift > 1.5 mm**: Re-center unwind chuck, verify edge-guide sensor cleanliness.

## 4. Safety Interlocks (MANDATORY)
- NEVER bypass safety doors, light curtains (14 ms response), or two-hand jog controls.
- Always perform Lockout/Tagout (LOTO) before clearing a jam in the punching die station.
- Maximum pneumatic supply pressure is **8.0 bar**. Exceeding 8.0 bar triggers the main relief valve.
