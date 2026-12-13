
let itemDetails = null;

const DELIVERY_FEE = 40;
const MAX_QUANTITY = 10;

// AUTHENTICATION
function getAuthToken() {
    return localStorage.getItem('authToken') ||
           sessionStorage.getItem('authToken');
}

function getUserDetail(key) {
    return localStorage.getItem(key) ||
           sessionStorage.getItem(key) || '';
}

// LOAD RAZORPAY
function loadRazorpay() {
    return new Promise((resolve, reject) => {
        if (window.Razorpay) return resolve(true);

        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';

        script.onload = () => resolve(true);
        script.onerror = () => reject(
            new Error('Razorpay failed to load.')
        );

        document.body.appendChild(script);
    });
}

// LOAD SELECTED ITEM
document.addEventListener('DOMContentLoaded', function () {
    try {
        const storedItem = sessionStorage.getItem('buyNowItem');

        if (!storedItem) {
            window.location.href = 'finalp.html';
            return;
        }

        itemDetails = JSON.parse(storedItem);

        if (!itemDetails || !itemDetails.price) {
            window.location.href = 'finalp.html';
            return;
        }

        displayItemDetails();
        updatePriceDetails();

    } catch (error) {
        console.error('Error loading order details:', error);
        window.location.href = 'finalp.html';
    }
});

// DISPLAY SELECTED PRODUCT
function displayItemDetails() {
    if (!itemDetails) return;

    const selectedItem = document.getElementById('selectedItem');

    if (!selectedItem) return;

    selectedItem.innerHTML = `
        <img
            src="${itemDetails.image}"
            alt="${itemDetails.name}"
            class="item-image"
        >

        <div class="item-info">
            <h2>${itemDetails.name}</h2>
            <p>${itemDetails.description || ''}</p>
            <p class="price">${itemDetails.price}</p>
        </div>
    `;
}

// UPDATE QUANTITY
function updateQuantity(change) {
    const quantityInput = document.getElementById('quantity');

    if (!quantityInput) return;

    const currentQuantity = parseInt(quantityInput.value, 10);
    const newQuantity = currentQuantity + change;

    if (newQuantity >= 1 && newQuantity <= MAX_QUANTITY) {
        quantityInput.value = newQuantity;

        const quantityDisplay =
            document.getElementById('quantityDisplay');

        if (quantityDisplay) {
            quantityDisplay.textContent = newQuantity;
        }

        updatePriceDetails();
    }
}

// GET NUMERIC PRODUCT PRICE
function getBasePrice() {
    return parseFloat(
        String(itemDetails.price).replace(/[^0-9.]/g, '')
    ) || 0;
}

// UPDATE PRICE DETAILS
function updatePriceDetails() {
    if (!itemDetails) return 0;

    const quantity = parseInt(
        document.getElementById('quantity').value,
        10
    );

    const basePrice = getBasePrice();
    const itemTotal = basePrice * quantity;
    const total = itemTotal + DELIVERY_FEE;

    document.getElementById('itemPrice').textContent =
        `₹${basePrice.toFixed(2)}`;

    document.getElementById('quantityDisplay').textContent =
        quantity;

    document.getElementById('totalAmount').textContent =
        `₹${total.toFixed(2)}`;

    return total;
}

// OPEN RAZORPAY CHECKOUT
async function openRazorpay() {
    if (!itemDetails) {
        alert('Unable to load your order details. Please try again.');
        return;
    }

    const token = getAuthToken();

    if (!token) {
        alert('Please login before making a payment.');
        return;
    }

    const quantityInput = document.getElementById('quantity');
    const quantity = parseInt(quantityInput.value, 10);

    if (!Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > MAX_QUANTITY) {
        alert('Please select a valid quantity.');
        return;
    }

    const basePrice = getBasePrice();

    if (basePrice <= 0) {
        alert('Invalid product price.');
        return;
    }

    const total = updatePriceDetails();

    const payButton = document.querySelector(
        'button[onclick="openRazorpay()"]'
    );

    if (payButton) payButton.disabled = true;

    try {
        await loadRazorpay();

        // CREATE ORDER THROUGH BACKEND
        const orderResponse = await fetch(
            'https://royal-bites-api.onrender.com/api/payment/create-order',
            {
                method: 'POST',

                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },

                body: JSON.stringify({
                    items: [
                        {
                            name: itemDetails.name,
                            price: basePrice,
                            image: itemDetails.image || '',
                            description: itemDetails.description || '',
                            quantity: quantity
                        }
                    ]
                })
            }
        );

        const orderData = await orderResponse.json();

        if (!orderResponse.ok ||
            !orderData.success ||
            !orderData.keyId ||
            !orderData.razorpayOrderId ||
            !orderData.amount ||
            !orderData.currency ||
            !orderData.orderId) {
            throw new Error(
                orderData.message || 'Unable to create payment order.'
            );
        }

        // RAZORPAY OPTIONS
        const options = {
            key: orderData.keyId,

            amount: orderData.amount,

            currency: orderData.currency,

            name: 'Royal Bites',

            description: `Order: ${itemDetails.name} x${quantity}`,

            order_id: orderData.razorpayOrderId,

            handler: async function (response) {
                await handlePaymentSuccess(
                    response,
                    orderData,
                    quantity
                );
            },

            prefill: {
                name: getUserDetail('userName'),
                email: getUserDetail('userEmail'),
                contact: getUserDetail('userPhone')
            },

            theme: {
                color: '#D4AF37'
            },

            modal: {
                ondismiss: function () {
                    if (payButton) payButton.disabled = false;
                }
            }
        };

        const razorpay = new window.Razorpay(options);

        razorpay.on('payment.failed', function (error) {
            console.error('Razorpay payment failed:', error);

            alert('Payment failed. Please try again.');

            if (payButton) payButton.disabled = false;
        });

        razorpay.open();

    } catch (error) {
        console.error('Buy Now checkout error:', error);

        alert(error.message || 'Unable to start payment.');

        if (payButton) payButton.disabled = false;
    }
}

// VERIFY PAYMENT AND SAVE ORDER IN MONGODB
async function handlePaymentSuccess(
    response,
    createdOrder,
    quantity
) {
    try {
        const token = getAuthToken();

        if (!token) {
            throw new Error('Login session not found.');
        }

        // VERIFY PAYMENT THROUGH BACKEND
        const verificationResponse = await fetch(
            'https://royal-bites-api.onrender.com/api/payment/verify',
            {
                method: 'POST',

                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },

                body: JSON.stringify({
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature
                })
            }
        );

        const result = await verificationResponse.json();

        if (!verificationResponse.ok || !result.success) {
            throw new Error(
                result.message || 'Payment verification failed.'
            );
        }

        // ORDER DETAILS FOR SUCCESS PAGE
        const basePrice = getBasePrice();
        const subtotal = basePrice * quantity;

        const orderDetails = {
            orderId: createdOrder.orderId,

            item: itemDetails,

            items: [
                {
                    ...itemDetails,
                    price: basePrice,
                    quantity: quantity
                }
            ],

            quantity: quantity,

            paymentId: response.razorpay_payment_id,

            date: new Date().toISOString(),

            status: 'Processing',

            subtotal: subtotal,

            deliveryFee: DELIVERY_FEE,

            total: subtotal + DELIVERY_FEE,

            paymentMethod: 'Razorpay'
        };

        sessionStorage.setItem(
            'orderDetails',
            JSON.stringify(orderDetails)
        );

        // CLEAR BUY NOW ITEM AFTER VERIFIED PAYMENT
        sessionStorage.removeItem('buyNowItem');
        window.location.href = 'order-success.html';

    } catch (error) {
        console.error('Buy Now payment verification error:', error);

        alert(
            'Payment verification could not be completed. ' +
            'Please contact support before attempting another payment.'
        );
    }
}
