# Printer Doctor

Diagnoses why a printer attached to a Mac does not print and tells the user what to do about it.

## Devices

**Device**:
A physical thing attached to the Mac that the app shows on its own tab: a **Printer** or a **Scanner**.
_Avoid_: Machine, peripheral

**Printer**:
A **Device** that prints, identified by its serial number. It owns its **Supplies**. A multifunction device that prints is a **Printer**.
_Avoid_: Machine

**Scanner**:
A **Device** that only scans, which the system also lists as a **Queue**. The app diagnoses it with its own **Checks** (is it on USB, does macOS offer it for scanning, does it answer and describe its glass) and can scan from it. Scans are not **Jobs**: the system's queue of a **Scanner** never holds any.
_Avoid_: Printer (for a scanner)

**Queue**:
A destination the operating system prints to that points at one **Printer** over one connection (USB or network). One **Printer** can have several **Queues**.
_Avoid_: Printer (for the OS-level entry), destination

**Job**:
One document sent to a **Queue**, with its state and the number of pages the printing system counted as printed (not proof that paper came out).
_Avoid_: Task, print

**Supply**:
A consumable part of a **Printer** with a reported level, e.g. toner.
_Avoid_: Marker, consumable, cartridge

## Diagnosis

**Check**:
A single question asked about a **Printer** or a **Queue**, e.g. "is the toner empty?".
_Avoid_: Test, probe

**Finding**:
The outcome of one **Check**: ok, warning or error, with a human-readable explanation and a **Recommendation**.
_Avoid_: Result, issue

**Recommendation**:
What the user should do about a **Finding**: a short instruction, optionally numbered steps and a command to copy.
_Avoid_: Fix, remedy, solution

**Verdict**:
The one-sentence answer to "why doesn't it print?", derived from the most severe **Finding**, shown on the **Printer**'s tab together with that **Finding**'s **Recommendation**. A **Scanner** has a **Verdict** too, from its own **Findings** ("Ready to scan" when all passed); it never decides the top-level one.
_Avoid_: Summary, status
