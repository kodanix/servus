"""Exact arithmetic for chat. A tiny expression language: no names, attributes or code."""

import ast
import math
import operator
import re
import statistics
from datetime import date

from servus.core.config import UserError

BINARY = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}
FUNCTIONS = {
    "sum": sum,
    "min": min,
    "max": max,
    "abs": abs,
    "round": round,
    "len": len,
    "count": len,
    "sqrt": math.sqrt,
    "log": math.log,
    "log10": math.log10,
    "exp": math.exp,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "radians": math.radians,
    "degrees": math.degrees,
    "floor": math.floor,
    "ceil": math.ceil,
    "mean": statistics.fmean,
    "average": statistics.fmean,
    "avg": statistics.fmean,
    "median": statistics.median,
    "stdev": statistics.stdev,
    "days": lambda a, b: abs((date.fromisoformat(b) - date.fromisoformat(a)).days),
}
CONSTANTS = {"pi": math.pi, "e": math.e}


def power(base, exponent):
    if abs(exponent) > 1000 or abs(base) > 1e12:
        raise ValueError
    return base**exponent


def readable(text):
    """Turn the way people write sums into the expression language."""
    text = text.strip().rstrip("=?").replace("×", "*").replace("·", "*").replace("÷", "/")
    text = text.replace("−", "-").replace("^", "**").replace("√", "sqrt").replace("π", "pi")
    text = re.sub(r"(?<=\d),(?=\d{3}(?:\D|$))(?![^(\[]*[)\]])", "", text)
    text = re.sub(r"([\d.]+)\s*%\s*(?:of|x|\*)\s*", r"(\1/100)*", text, flags=re.I)
    # "200 + 15%" means 15% of 200 more, as on every pocket calculator.
    text = re.sub(r"^\s*([\d.]+)\s*([+-])\s*([\d.]+)\s*%\s*$", r"\1*(1\g<2>\3/100)", text)
    text = re.sub(r"([\d.]+)\s*%(?!\s*[\d(])", r"(\1/100)", text)
    return re.sub(r"(?<=[\d)])\s*x\s*(?=[\d(])", "*", text)


def evaluate(node):
    match node:
        case ast.Expression(body=body):
            return evaluate(body)
        case ast.Constant(value=int() | float() | str() as value) if not isinstance(value, bool):
            return value
        case ast.Name(id=name) if name.lower() in CONSTANTS:
            return CONSTANTS[name.lower()]
        case ast.UnaryOp(op=ast.USub(), operand=value):
            return -evaluate(value)
        case ast.UnaryOp(op=ast.UAdd(), operand=value):
            return evaluate(value)
        case ast.BinOp(left=left, op=ast.Pow(), right=right):
            return power(evaluate(left), evaluate(right))
        case ast.BinOp(left=left, op=op, right=right) if type(op) in BINARY:
            left, right = evaluate(left), evaluate(right)
            if isinstance(left, str | list) or isinstance(right, str | list):
                raise ValueError
            return BINARY[type(op)](left, right)
        case ast.List(elts=items) | ast.Tuple(elts=items):
            return [evaluate(item) for item in items]
        case ast.Call(func=ast.Name(id=name), args=args, keywords=[]) if name.lower() in FUNCTIONS:
            values = [evaluate(item) for item in args]
            if len(values) > 1 and name.lower() in {
                "sum", "mean", "average", "avg", "median", "stdev", "count", "len",
            }:  # fmt: skip
                values = [values]
            return FUNCTIONS[name.lower()](*values)
    raise ValueError


def calculate(text):
    if len(text) > 4000:
        raise UserError("Shorten this calculation, or put the numbers in a spreadsheet.")
    try:
        result = evaluate(ast.parse(readable(text), mode="eval"))
        if isinstance(result, float):
            if not math.isfinite(result):
                raise ValueError
            result = float(f"{result:.12g}")
            result = int(result) if result.is_integer() and abs(result) < 1e15 else result
        if not isinstance(result, int | float | list):
            raise ValueError
        if isinstance(result, int) and abs(result) > 10**60:
            raise ValueError
        return result
    except ZeroDivisionError:
        raise UserError("This divides by zero.") from None
    except (ValueError, TypeError, SyntaxError, OverflowError, RecursionError, statistics.StatisticsError):
        raise UserError(
            "Write only numbers, + - * / ^ % and functions such as sqrt(), sum([1,2]), mean([1,2]) or "
            "round(). Look up unknown values first."
        ) from None
