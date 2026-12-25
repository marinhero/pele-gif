# Several diagrams in one file

Every Mermaid block becomes its own GIF.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant W as Web
  participant Q as Queue
  U->>+W: Submit order
  alt in stock
    W->>Q: Publish event
    loop every 5s
      Q-->>Q: Retry until delivered
    end
    W-->>U: Confirmed
  else sold out
    W-->>-U: Sorry
  end
  Note over W,Q: Delivery is at least once
```

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ ITEM : contains
```

```mermaid
classDiagram
  Shape <|-- Circle
  Shape <|-- Square
  Shape : +area() float
  Circle : +float radius
  Square : +float side
```

```mermaid
pie title Where the time goes
  "Coding" : 45
  "Reviewing" : 30
  "Naming things" : 25
```
