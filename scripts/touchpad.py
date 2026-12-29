from __future__ import annotations
import time

class Touchpad:
    def __init__(self, name: str) -> None:
        from evdev import AbsInfo, UInput, ecodes
        self.e = ecodes
        wide, tall = AbsInfo(0, 0, 4000, 0, 0, 40), AbsInfo(0, 0, 2500, 0, 0, 40)
        self.pad = UInput(
            {
                ecodes.EV_KEY: [
                    ecodes.BTN_LEFT, ecodes.BTN_TOOL_FINGER, ecodes.BTN_TOOL_DOUBLETAP,
                    ecodes.BTN_TOOL_TRIPLETAP, ecodes.BTN_TOUCH,
                ],
                ecodes.EV_ABS: [
                    (ecodes.ABS_X, wide), (ecodes.ABS_Y, tall),
                    (ecodes.ABS_MT_SLOT, AbsInfo(0, 0, 4, 0, 0, 0)),
                    (ecodes.ABS_MT_TRACKING_ID, AbsInfo(0, 0, 65535, 0, 0, 0)),
                    (ecodes.ABS_MT_POSITION_X, wide), (ecodes.ABS_MT_POSITION_Y, tall),
                ],
            },
            name=name,
            bustype=0x18,
            input_props=[ecodes.INPUT_PROP_POINTER, ecodes.INPUT_PROP_BUTTONPAD],
        )
        time.sleep(2)
    def fingers(self, at: list[tuple[int, int] | None]) -> None:
        e, pad = self.e, self.pad
        for slot, where in enumerate(at):
            pad.write(e.EV_ABS, e.ABS_MT_SLOT, slot)
            if where is None:
                pad.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, -1)
                continue
            pad.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, 100 + slot)
            pad.write(e.EV_ABS, e.ABS_MT_POSITION_X, where[0])
            pad.write(e.EV_ABS, e.ABS_MT_POSITION_Y, where[1])
        down = sum(1 for where in at if where)
        pad.write(e.EV_KEY, e.BTN_TOUCH, int(down > 0))
        pad.write(e.EV_KEY, e.BTN_TOOL_DOUBLETAP, int(down == 2))
        first = next((where for where in at if where), None)
        if first:
            pad.write(e.EV_ABS, e.ABS_X, first[0])
            pad.write(e.EV_ABS, e.ABS_Y, first[1])
        pad.syn()
        time.sleep(0.012)
