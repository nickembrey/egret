# Sample: Counting Loops

Each paper has its own numbers. Write one number in each answer box.

### 1. A counting loop (6 points)

Consider this program.

```cpp
#include <iostream>

int main() {
    int total = 0;
    for (int i = 0; i < LIMIT; i = i + STEP) {
        total = total + 1;
    }
    std::cout << total << "\n";
    return 0;
}
```

| Name | Value on your paper |
| --- | --- |
| `LIMIT` | [[limit]] |
| `STEP` | [[step]] |

:::numeric{id="loop-count" prompt="What does the program print?" answer="6" points="3"}
:::

:::numeric{id="loop-last" prompt="What is the last value of i for which the loop body runs?" answer="10" points="3"}
:::

### 2. Integer division (2 points)

:::numeric{id="division" prompt="What is the value of the C++ expression 17 / 5?" answer="3" points="2"}
:::

### 3. Loop keywords (2 points)

:::multiple-choice{id="keyword" prompt="Which keyword leaves a loop immediately?" answer="1" points="1"}
- continue
- break
- return 0
:::

:::true-false{id="while-zero" prompt="A while loop can run its body zero times." answer="true" points="1"}
:::
