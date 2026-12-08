package so.orden.Orden

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PenButtonTest {
  private val finger = 1
  private val mouse = 3
  private val primary = 0x20
  private val secondary = 0x40
  private val left = 0x01
  private val right = 0x02

  @Test
  fun theSPenSideButtonHeldMakesThePenAnEraser() {
    assertTrue(PenButton.rubs(PenButton.STYLUS, primary))
    assertEquals(PenButton.ERASER, PenButton.toolFor(PenButton.STYLUS, primary))
  }

  @Test
  fun eitherBarrelButtonOfAnyStylusDoes() {
    assertEquals(PenButton.ERASER, PenButton.toolFor(PenButton.STYLUS, secondary))
    assertEquals(PenButton.ERASER, PenButton.toolFor(PenButton.STYLUS, primary or secondary or left))
  }

  @Test
  fun aPenWithNoButtonHeldStaysAPen() {
    assertFalse(PenButton.rubs(PenButton.STYLUS, 0))
    assertEquals(PenButton.STYLUS, PenButton.toolFor(PenButton.STYLUS, left))
  }

  @Test
  fun fingersMiceAndRealErasersAreLeftAlone() {
    assertEquals(finger, PenButton.toolFor(finger, primary))
    assertEquals(mouse, PenButton.toolFor(mouse, right))
    assertEquals(PenButton.ERASER, PenButton.toolFor(PenButton.ERASER, 0))
  }

  @Test
  fun theEraserThePageSeesIsToldFromTheSideButton() {
    assertTrue(PenButton.sideFor(false, PenButton.STYLUS, primary))
    assertTrue(PenButton.sideFor(true, PenButton.STYLUS, 0))
    assertTrue(PenButton.sideFor(true, finger, 0))
    assertFalse(PenButton.sideFor(true, PenButton.ERASER, 0))
    assertFalse(PenButton.sideFor(false, PenButton.STYLUS, 0))
  }

  @Test
  fun theBarrelBitsAreTakenOffSoTheBrowserSeesNoPhantomPress() {
    assertEquals(0, PenButton.buttonsFor(primary))
    assertEquals(left, PenButton.buttonsFor(primary or left))
    assertEquals(right, PenButton.buttonsFor(secondary or right))
  }

  @Test
  fun aBarrelButtonPressedWhileHoveringIsSwallowed() {
    assertTrue(PenButton.swallowed(PenButton.BUTTON_PRESS, primary))
    assertTrue(PenButton.swallowed(PenButton.BUTTON_RELEASE, secondary))
  }

  @Test
  fun mouseButtonsAndOtherActionsPassThrough() {
    assertFalse(PenButton.swallowed(PenButton.BUTTON_PRESS, left))
    assertFalse(PenButton.swallowed(PenButton.BUTTON_PRESS, right or primary))
    assertFalse(PenButton.swallowed(PenButton.BUTTON_PRESS, 0))
    assertFalse(PenButton.swallowed(0, primary))
    assertFalse(PenButton.swallowed(2, primary))
  }
}
